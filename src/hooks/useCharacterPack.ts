import { useEffect, useRef, useState } from "react";
import {
  BUNDLED_CHARACTER_PACKS,
  decodeBundledSprite,
  getCharacterPackEntry,
  parseCharacterDefinition,
  type CharacterId,
  type LoadedCharacterPack
} from "../characters";

export interface LoadedCharacterAssets {
  pack: LoadedCharacterPack;
  spriteImage: ImageBitmap;
}

export interface CharacterPackResolution extends LoadedCharacterAssets {
  loadedCharacterId: CharacterId;
  fallbackError: string | null;
}

export interface CharacterPackState {
  pack: LoadedCharacterPack | null;
  spriteImage: ImageBitmap | null;
  requestedCharacterId: CharacterId;
  loadedCharacterId: CharacterId | null;
  loading: boolean;
  error: string | null;
}

export type CharacterAssetsLoader = (
  characterId: CharacterId,
  signal: AbortSignal
) => Promise<LoadedCharacterAssets>;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown character-pack error.";
}

export async function loadCharacterAssets(
  characterId: CharacterId,
  signal: AbortSignal
): Promise<LoadedCharacterAssets> {
  const entry = getCharacterPackEntry(characterId);
  const bundled = BUNDLED_CHARACTER_PACKS[characterId];
  const definition = parseCharacterDefinition(bundled.definition);
  const spriteImage = await decodeBundledSprite(characterId);
  if (signal.aborted) {
    spriteImage.close();
    throw new DOMException("Character load aborted.", "AbortError");
  }
  if (
    spriteImage.width !== definition.sprite.imageWidth
    || spriteImage.height !== definition.sprite.imageHeight
  ) {
    throw new Error(
      `Sprite dimensions are ${spriteImage.width}×${spriteImage.height}; `
      + `character.json declares ${definition.sprite.imageWidth}×${definition.sprite.imageHeight}.`
    );
  }
  const pack: LoadedCharacterPack = {
    definition,
    definitionUrl: `bundled:${entry.path}/character.json`,
    spriteUrl: `bundled:${entry.path}/${definition.sprite.path}`,
  };
  return { pack, spriteImage };
}

/**
 * Resolve a selected pack and recover to the bundled default when any stage of
 * a non-default pack fails (definition fetch/validation, PNG decode, or size).
 */
export async function resolveCharacterPackSelection(
  requestedCharacterId: CharacterId,
  signal: AbortSignal,
  loader: CharacterAssetsLoader = loadCharacterAssets
): Promise<CharacterPackResolution> {
  try {
    const assets = await loader(requestedCharacterId, signal);
    return {
      ...assets,
      loadedCharacterId: requestedCharacterId,
      fallbackError: null
    };
  } catch (primaryError) {
    if (signal.aborted || requestedCharacterId === "default") throw primaryError;

    try {
      const fallback = await loader("default", signal);
      return {
        ...fallback,
        loadedCharacterId: "default",
        fallbackError: `${getCharacterPackEntry(requestedCharacterId).label} could not be loaded. `
          + `Showing Pip instead. ${errorMessage(primaryError)}`
      };
    } catch (fallbackError) {
      if (signal.aborted) throw fallbackError;
      throw new Error(
        `${getCharacterPackEntry(requestedCharacterId).label} and the Pip fallback could not be loaded. `
        + `${errorMessage(primaryError)} ${errorMessage(fallbackError)}`
      );
    }
  }
}

/** Small monotonic guard used in addition to AbortController for non-cooperative loaders. */
export class LatestCharacterLoadGuard {
  private latestRequest = 0;

  begin(): number {
    this.latestRequest += 1;
    return this.latestRequest;
  }

  isLatest(request: number): boolean {
    return request === this.latestRequest;
  }
}

export function useCharacterPack(
  characterId: CharacterId,
  reloadToken = 0
): CharacterPackState {
  const [state, setState] = useState<CharacterPackState>({
    pack: null,
    spriteImage: null,
    requestedCharacterId: characterId,
    loadedCharacterId: null,
    loading: true,
    error: null
  });
  const guard = useRef(new LatestCharacterLoadGuard());

  useEffect(() => {
    const controller = new AbortController();
    const request = guard.current.begin();

    // Keep the last verified pack visible while its replacement loads.
    setState((current) => ({
      ...current,
      requestedCharacterId: characterId,
      loading: true,
      error: null
    }));

    void resolveCharacterPackSelection(characterId, controller.signal)
      .then((resolution) => {
        if (controller.signal.aborted || !guard.current.isLatest(request)) return;
        setState({
          pack: resolution.pack,
          spriteImage: resolution.spriteImage,
          requestedCharacterId: characterId,
          loadedCharacterId: resolution.loadedCharacterId,
          loading: false,
          error: resolution.fallbackError
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || !guard.current.isLatest(request)) return;
        setState((current) => ({
          ...current,
          requestedCharacterId: characterId,
          loading: false,
          error: errorMessage(error)
        }));
      });

    return () => controller.abort();
  }, [characterId, reloadToken]);

  // Effects start after render; expose the new request immediately without
  // misreporting the previously loaded pack as a fallback for one paint.
  return state.requestedCharacterId === characterId
    ? state
    : {
      ...state,
      requestedCharacterId: characterId,
      loading: true,
      error: null
    };
}
