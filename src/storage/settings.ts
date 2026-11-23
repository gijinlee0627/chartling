import { isCharacterId, type CharacterId } from "../characters/catalog";

export type CompanionMode = "idle" | "long" | "short";

export interface Point {
  x: number;
  y: number;
}

export interface CompanionSettings {
  characterId: CharacterId;
  mode: CompanionMode;
  freePosition: Point;
  controllerPosition: Point;
  scale: number;
  speed: number;
  debug: boolean;
  attached: boolean;
  characterVisible: boolean;
  controllerCollapsed: boolean;
}

const STORAGE_KEY = "chartling.settings.v3";
const PREVIOUS_STORAGE_KEY = "chartling.settings.v2";
const LEGACY_STORAGE_KEY = "chartling.settings.v1";

export const CHARACTER_SCALE_MIN = 0.5;
export const CHARACTER_SCALE_MAX = 3;
export const CHARACTER_SCALE_STEP = 0.25;

export function defaultSettings(): CompanionSettings {
  const viewportWidth = Number.isFinite(globalThis.innerWidth) ? globalThis.innerWidth : 1280;
  const viewportHeight = Number.isFinite(globalThis.innerHeight) ? globalThis.innerHeight : 720;
  return {
    characterId: "default",
    mode: "idle",
    freePosition: {
      x: Math.max(16, Math.min(viewportWidth - 180, viewportWidth * 0.68)),
      y: Math.max(96, Math.min(viewportHeight - 220, viewportHeight * 0.48))
    },
    controllerPosition: { x: 18, y: 18 },
    scale: CHARACTER_SCALE_MIN,
    speed: 1,
    debug: false,
    attached: true,
    characterVisible: true,
    controllerCollapsed: false
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function sanitizePoint(value: unknown, fallback: Point): Point {
  if (!isObject(value)) return fallback;
  return {
    x: finiteNumber(value.x, fallback.x, -10_000_000, 10_000_000),
    y: finiteNumber(value.y, fallback.y, -10_000_000, 10_000_000)
  };
}

export function sanitizeSettings(value: unknown): CompanionSettings {
  const defaults = defaultSettings();
  if (!isObject(value)) return defaults;

  const mode = value.mode === "long" || value.mode === "short" || value.mode === "idle"
    ? value.mode
    : defaults.mode;

  return {
    characterId: isCharacterId(value.characterId) ? value.characterId : defaults.characterId,
    mode,
    freePosition: sanitizePoint(value.freePosition, defaults.freePosition),
    controllerPosition: sanitizePoint(value.controllerPosition, defaults.controllerPosition),
    scale: finiteNumber(
      value.scale,
      defaults.scale,
      CHARACTER_SCALE_MIN,
      CHARACTER_SCALE_MAX
    ),
    speed: finiteNumber(value.speed, defaults.speed, 0.5, 2),
    debug: typeof value.debug === "boolean" ? value.debug : defaults.debug,
    attached: typeof value.attached === "boolean" ? value.attached : defaults.attached,
    characterVisible: typeof value.characterVisible === "boolean"
      ? value.characterVisible
      : defaults.characterVisible,
    controllerCollapsed: typeof value.controllerCollapsed === "boolean"
      ? value.controllerCollapsed
      : defaults.controllerCollapsed
  };
}

function extensionStorageAvailable(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

export async function loadSettings(): Promise<CompanionSettings> {
  if (extensionStorageAvailable()) {
    const result = await chrome.storage.local.get([
      STORAGE_KEY,
      PREVIOUS_STORAGE_KEY,
      LEGACY_STORAGE_KEY
    ]);
    if (result[STORAGE_KEY] !== undefined) return sanitizeSettings(result[STORAGE_KEY]);
    if (result[PREVIOUS_STORAGE_KEY] !== undefined) {
      return sanitizeSettings(result[PREVIOUS_STORAGE_KEY]);
    }
    if (result[LEGACY_STORAGE_KEY] !== undefined) {
      return sanitizeSettings({
        ...(isObject(result[LEGACY_STORAGE_KEY]) ? result[LEGACY_STORAGE_KEY] : {}),
        attached: true
      });
    }
    return defaultSettings();
  }

  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (current !== null) return sanitizeSettings(JSON.parse(current));
    const previous = localStorage.getItem(PREVIOUS_STORAGE_KEY);
    if (previous !== null) return sanitizeSettings(JSON.parse(previous));
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) ?? "null");
    return sanitizeSettings({ ...(isObject(legacy) ? legacy : {}), attached: true });
  } catch {
    return defaultSettings();
  }
}

export async function saveSettings(settings: CompanionSettings): Promise<void> {
  if (extensionStorageAvailable()) {
    await chrome.storage.local.set({ [STORAGE_KEY]: settings });
    return;
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
