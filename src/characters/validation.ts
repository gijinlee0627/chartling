import {
  ANIMATION_MODES,
  CONTACT_ANCHOR_NAMES,
  type AnimationMode,
  type CharacterDefinition,
} from "../types";

export const CHARACTER_SCHEMA_VERSION = 2 as const;
export const ENGINE_VERSION = "0.1.0";

export interface CharacterValidationIssue {
  readonly path: string;
  readonly message: string;
}

export type CharacterValidationResult =
  | { readonly ok: true; readonly value: CharacterDefinition; readonly issues: readonly [] }
  | { readonly ok: false; readonly issues: readonly CharacterValidationIssue[] };

export interface CharacterValidationOptions {
  readonly engineVersion?: string;
}

export class CharacterValidationError extends Error {
  readonly issues: readonly CharacterValidationIssue[];

  constructor(issues: readonly CharacterValidationIssue[]) {
    const summary = issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
    super(`Invalid character pack (${issues.length} issue${issues.length === 1 ? "" : "s"}):\n${summary}`);
    this.name = "CharacterValidationError";
    this.issues = issues;
  }
}

export function validateCharacterDefinition(
  input: unknown,
  options: CharacterValidationOptions = {},
): CharacterValidationResult {
  const issues: CharacterValidationIssue[] = [];
  const root = asRecord(input);
  if (!root) {
    return {
      ok: false,
      issues: [{ path: "$", message: "Expected a JSON object." }],
    };
  }

  const schemaVersion = integer(
    root.schemaVersion,
    "schemaVersion",
    issues,
    1,
    Number.MAX_SAFE_INTEGER,
  );
  if (schemaVersion !== null && schemaVersion !== CHARACTER_SCHEMA_VERSION) {
    issue(
      issues,
      "schemaVersion",
      `Unsupported schema version; this engine supports version ${CHARACTER_SCHEMA_VERSION}.`,
    );
  }

  requiredString(root.minimumEngineVersion, "minimumEngineVersion", issues, 1, 64);
  requiredString(root.id, "id", issues, 1, 64);
  requiredString(root.name, "name", issues, 1, 128);
  requiredString(root.version, "version", issues, 1, 64);
  requiredString(root.author, "author", issues, 1, 128);
  requiredString(root.description, "description", issues, 0, 1_000);

  if (typeof root.id === "string" && !/^[a-z0-9][a-z0-9._-]*$/.test(root.id)) {
    issue(issues, "id", "Use lowercase letters, digits, dots, underscores, or hyphens.");
  }
  if (typeof root.version === "string" && !isSemver(root.version)) {
    issue(issues, "version", "Expected a semantic version such as 1.2.3.");
  }
  if (typeof root.minimumEngineVersion === "string" && !isSemver(root.minimumEngineVersion)) {
    issue(issues, "minimumEngineVersion", "Expected a semantic version such as 0.1.0.");
  }

  const engineVersion = options.engineVersion ?? ENGINE_VERSION;
  if (!isSemver(engineVersion)) {
    throw new TypeError("engineVersion must be a semantic version.");
  }
  if (
    typeof root.minimumEngineVersion === "string" &&
    isSemver(root.minimumEngineVersion) &&
    compareSemver(root.minimumEngineVersion, engineVersion) > 0
  ) {
    issue(
      issues,
      "minimumEngineVersion",
      `Requires engine ${root.minimumEngineVersion}, but the current engine is ${engineVersion}.`,
    );
  }

  const sprite = asRecord(root.sprite);
  if (!sprite) {
    issue(issues, "sprite", "Expected a sprite-sheet object.");
  } else {
    validateSprite(sprite, issues);
  }

  const animations = asRecord(root.animations);
  if (!animations) {
    issue(issues, "animations", "Expected an animations object.");
  } else {
    for (const mode of ANIMATION_MODES) {
      validateAnimation(animations[mode], mode, sprite ?? {}, issues);
    }
  }

  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    value: input as CharacterDefinition,
    issues: [],
  };
}

export function parseCharacterDefinition(
  input: unknown,
  options: CharacterValidationOptions = {},
): CharacterDefinition {
  const result = validateCharacterDefinition(input, options);
  if (!result.ok) throw new CharacterValidationError(result.issues);
  return result.value;
}

function validateSprite(sprite: Record<string, unknown>, issues: CharacterValidationIssue[]): void {
  requiredString(sprite.path, "sprite.path", issues, 1, 512);
  if (typeof sprite.path === "string" && !isSafeRelativeAssetPath(sprite.path)) {
    issue(issues, "sprite.path", "Expected a safe pack-relative asset path.");
  }

  const frameWidth = integer(sprite.frameWidth, "sprite.frameWidth", issues, 1, 2_048);
  const frameHeight = integer(sprite.frameHeight, "sprite.frameHeight", issues, 1, 2_048);
  const columns = integer(sprite.columns, "sprite.columns", issues, 1, 1_024);
  const rows = integer(sprite.rows, "sprite.rows", issues, 1, 1_024);
  const imageWidth = integer(sprite.imageWidth, "sprite.imageWidth", issues, 1, 32_768);
  const imageHeight = integer(sprite.imageHeight, "sprite.imageHeight", issues, 1, 32_768);

  if (frameWidth && columns && imageWidth && frameWidth * columns !== imageWidth) {
    issue(issues, "sprite.imageWidth", "Must equal frameWidth × columns.");
  }
  if (frameHeight && rows && imageHeight && frameHeight * rows !== imageHeight) {
    issue(issues, "sprite.imageHeight", "Must equal frameHeight × rows.");
  }
}

function validateAnimation(
  input: unknown,
  mode: AnimationMode,
  sprite: Record<string, unknown>,
  issues: CharacterValidationIssue[],
): void {
  const path = `animations.${mode}`;
  const animation = asRecord(input);
  if (!animation) {
    issue(issues, path, "Expected an animation object.");
    return;
  }

  if (typeof animation.loop !== "boolean") {
    issue(issues, `${path}.loop`, "Expected a boolean.");
  }

  const frames = animation.frames;
  if (!Array.isArray(frames) || frames.length === 0) {
    issue(issues, `${path}.frames`, "Expected at least one frame.");
    return;
  }
  if (frames.length > 1_024) {
    issue(issues, `${path}.frames`, "An animation may contain at most 1024 frames.");
  }

  for (let index = 0; index < frames.length; index += 1) {
    validateFrame(frames[index], `${path}.frames[${index}]`, sprite, issues);
  }

  if (mode === "idle") return;

  const attachmentFrame = integer(
    animation.attachmentFrame,
    `${path}.attachmentFrame`,
    issues,
    0,
    Math.max(0, frames.length - 1),
  );
  if (attachmentFrame === null || attachmentFrame >= frames.length) return;

  const frame = asRecord(frames[attachmentFrame]);
  const anchors = frame ? asRecord(frame.anchors) : null;
  const anchorName = mode === "long" ? "longContact" : "shortContact";
  if (!anchors || !asRecord(anchors[anchorName])) {
    issue(
      issues,
      `${path}.frames[${attachmentFrame}].anchors.${anchorName}`,
      "The attachment frame must declare its matching contact anchor.",
    );
  }
}

function validateFrame(
  input: unknown,
  path: string,
  spriteDefinition: Record<string, unknown>,
  issues: CharacterValidationIssue[],
): void {
  const frame = asRecord(input);
  if (!frame) {
    issue(issues, path, "Expected a frame object.");
    return;
  }

  finiteNumber(frame.durationMs, `${path}.durationMs`, issues, 1, 60_000);

  const sprite = asRecord(frame.sprite);
  if (!sprite) {
    issue(issues, `${path}.sprite`, "Expected a sprite cell object.");
  } else {
    const maxColumn =
      typeof spriteDefinition.columns === "number"
        ? spriteDefinition.columns - 1
        : Number.MAX_SAFE_INTEGER;
    const maxRow =
      typeof spriteDefinition.rows === "number"
        ? spriteDefinition.rows - 1
        : Number.MAX_SAFE_INTEGER;
    integer(sprite.column, `${path}.sprite.column`, issues, 0, Math.max(0, maxColumn));
    integer(sprite.row, `${path}.sprite.row`, issues, 0, Math.max(0, maxRow));
  }

  const offset = validatePoint(frame.offset, `${path}.offset`, issues);
  if (offset) {
    const maximumOffsetX =
      typeof spriteDefinition.frameWidth === "number"
        ? spriteDefinition.frameWidth * 4
        : 32_768;
    const maximumOffsetY =
      typeof spriteDefinition.frameHeight === "number"
        ? spriteDefinition.frameHeight * 4
        : 32_768;
    if (Math.abs(offset.x) > maximumOffsetX || Math.abs(offset.y) > maximumOffsetY) {
      issue(
        issues,
        `${path}.offset`,
        `Offset must stay within ±${maximumOffsetX} horizontally and ±${maximumOffsetY} vertically.`,
      );
    }
  }

  if (frame.anchors === undefined) return;
  const anchors = asRecord(frame.anchors);
  if (!anchors) {
    issue(issues, `${path}.anchors`, "Expected an anchor object.");
    return;
  }

  const frameWidth =
    typeof spriteDefinition.frameWidth === "number" ? spriteDefinition.frameWidth : 0;
  const frameHeight =
    typeof spriteDefinition.frameHeight === "number" ? spriteDefinition.frameHeight : 0;
  for (const anchorName of CONTACT_ANCHOR_NAMES) {
    if (anchors[anchorName] === undefined) continue;
    const anchor = validatePoint(anchors[anchorName], `${path}.anchors.${anchorName}`, issues);
    if (!anchor) continue;
    if (
      frameWidth > 0 &&
      frameHeight > 0 &&
      (anchor.x < 0 || anchor.x > frameWidth || anchor.y < 0 || anchor.y > frameHeight)
    ) {
      issue(
        issues,
        `${path}.anchors.${anchorName}`,
        `Anchor must remain inside the ${frameWidth}×${frameHeight} sprite frame.`,
      );
    }
  }
}

function validatePoint(
  input: unknown,
  path: string,
  issues: CharacterValidationIssue[],
): { x: number; y: number } | null {
  const point = asRecord(input);
  if (!point) {
    issue(issues, path, "Expected an {x, y} point.");
    return null;
  }

  const x = finiteNumber(point.x, `${path}.x`, issues);
  const y = finiteNumber(point.y, `${path}.y`, issues);
  return x === null || y === null ? null : { x, y };
}

function requiredString(
  value: unknown,
  path: string,
  issues: CharacterValidationIssue[],
  minimumLength: number,
  maximumLength: number,
): string | null {
  if (typeof value !== "string") {
    issue(issues, path, "Expected a string.");
    return null;
  }
  if (value.length < minimumLength || value.length > maximumLength) {
    issue(issues, path, `Expected ${minimumLength}–${maximumLength} characters.`);
    return null;
  }
  return value;
}

function integer(
  value: unknown,
  path: string,
  issues: CharacterValidationIssue[],
  minimum: number,
  maximum: number,
): number | null {
  if (!Number.isInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    issue(issues, path, `Expected an integer from ${minimum} through ${maximum}.`);
    return null;
  }
  return value as number;
}

function finiteNumber(
  value: unknown,
  path: string,
  issues: CharacterValidationIssue[],
  minimum = -Number.MAX_VALUE,
  maximum = Number.MAX_VALUE,
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    issue(issues, path, `Expected a finite number from ${minimum} through ${maximum}.`);
    return null;
  }
  return value;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function issue(issues: CharacterValidationIssue[], path: string, message: string): void {
  issues.push({ path, message });
}

function isSafeRelativeAssetPath(path: string): boolean {
  if (path !== path.trim() || path.length === 0 || path.includes("\\")) return false;
  if (path.startsWith("/") || path.includes("?") || path.includes("#")) return false;
  if (/^[a-z][a-z\d+.-]*:/i.test(path)) return false;

  try {
    return !path
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .some((segment) => segment === ".." || segment === "." || segment.length === 0);
  } catch {
    return false;
  }
}

function isSemver(version: string): boolean {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version);
}

function compareSemver(left: string, right: string): number {
  const leftParts = left.split(/[+-]/, 1)[0].split(".").map(Number);
  const rightParts = right.split(/[+-]/, 1)[0].split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] > rightParts[index] ? 1 : -1;
    }
  }
  return 0;
}
