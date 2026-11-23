import type { CharacterDefinition } from "../types";
import {
  CharacterValidationError,
  parseCharacterDefinition,
  type CharacterValidationOptions,
} from "./validation";

export const DEFAULT_CHARACTER_PACK_PATH = "characters/default";

export interface ExtensionRuntimeLike {
  getURL(path: string): string;
}

export type CharacterPackFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface LoadCharacterPackOptions extends CharacterValidationOptions {
  readonly runtime?: ExtensionRuntimeLike | null;
  readonly fetcher?: CharacterPackFetch;
  readonly signal?: AbortSignal;
}

export interface LoadedCharacterPack {
  readonly definition: CharacterDefinition;
  readonly definitionUrl: string;
  readonly spriteUrl: string;
}

export type CharacterPackLoadErrorCode = "network" | "http" | "json" | "validation";

export class CharacterPackLoadError extends Error {
  readonly code: CharacterPackLoadErrorCode;
  readonly url: string;
  readonly status?: number;
  override readonly cause?: unknown;

  constructor(
    code: CharacterPackLoadErrorCode,
    url: string,
    message: string,
    options: { status?: number; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "CharacterPackLoadError";
    this.code = code;
    this.url = url;
    this.status = options.status;
    this.cause = options.cause;
  }
}

/**
 * Load and validate a packaged character definition. Relative paths are passed
 * through chrome.runtime.getURL when available, which makes this safe to call
 * from an MV3 content script running on an arbitrary host page.
 */
export async function loadCharacterPack(
  baseUrl: string = DEFAULT_CHARACTER_PACK_PATH,
  options: LoadCharacterPackOptions = {},
): Promise<LoadedCharacterPack> {
  const definitionUrl = resolveCharacterDefinitionUrl(baseUrl, options.runtime);
  const fetcher = options.fetcher ?? globalThis.fetch?.bind(globalThis);
  if (!fetcher) {
    throw new CharacterPackLoadError(
      "network",
      definitionUrl,
      "No Fetch implementation is available to load the character pack.",
    );
  }

  let response: Response;
  try {
    response = await fetcher(definitionUrl, {
      cache: "no-cache",
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (cause) {
    throw new CharacterPackLoadError(
      "network",
      definitionUrl,
      `Could not load character definition from ${definitionUrl}.`,
      { cause },
    );
  }

  if (!response.ok) {
    throw new CharacterPackLoadError(
      "http",
      definitionUrl,
      `Character definition request failed with HTTP ${response.status}.`,
      { status: response.status },
    );
  }

  let input: unknown;
  try {
    input = await response.json();
  } catch (cause) {
    throw new CharacterPackLoadError(
      "json",
      definitionUrl,
      "Character definition is not valid JSON.",
      { cause },
    );
  }

  let definition: CharacterDefinition;
  try {
    definition = parseCharacterDefinition(input, {
      engineVersion: options.engineVersion,
    });
  } catch (cause) {
    if (!(cause instanceof CharacterValidationError)) throw cause;
    throw new CharacterPackLoadError(
      "validation",
      definitionUrl,
      cause.message,
      { cause },
    );
  }

  return {
    definition,
    definitionUrl,
    spriteUrl: resolveCharacterAssetUrl(definitionUrl, definition.sprite.path),
  };
}

export function resolveCharacterDefinitionUrl(
  baseUrl: string,
  runtime: ExtensionRuntimeLike | null | undefined = detectExtensionRuntime(),
): string {
  if (typeof baseUrl !== "string" || baseUrl.trim().length === 0) {
    throw new TypeError("baseUrl must be a non-empty string.");
  }

  const definitionPath = isJsonUrl(baseUrl)
    ? baseUrl
    : `${baseUrl.replace(/\/+$/, "")}/character.json`;

  if (isAbsoluteUrl(definitionPath)) return definitionPath;

  const extensionPath = definitionPath.replace(/^\.\//, "").replace(/^\/+/, "");
  if (runtime) return runtime.getURL(extensionPath);

  if (typeof globalThis.location !== "undefined") {
    return new URL(definitionPath, globalThis.location.href).href;
  }

  throw new CharacterPackLoadError(
    "network",
    definitionPath,
    "Cannot resolve a relative character path without an extension runtime or document URL.",
  );
}

export function resolveCharacterAssetUrl(definitionUrl: string, assetPath: string): string {
  return new URL(assetPath, definitionUrl).href;
}

function detectExtensionRuntime(): ExtensionRuntimeLike | null {
  const candidate = (globalThis as typeof globalThis & {
    chrome?: { runtime?: { getURL?: unknown } };
  }).chrome?.runtime;

  return candidate && typeof candidate.getURL === "function"
    ? (candidate as ExtensionRuntimeLike)
    : null;
}

function isAbsoluteUrl(value: string): boolean {
  try {
    return Boolean(new URL(value));
  } catch {
    return false;
  }
}

function isJsonUrl(value: string): boolean {
  return /\.json(?:[?#].*)?$/i.test(value);
}

