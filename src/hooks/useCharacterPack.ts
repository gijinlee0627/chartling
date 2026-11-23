import { useEffect, useRef, useState } from "react";
import {
  getCharacterPackEntry,
  loadCharacterPack,
  type CharacterId,
  type LoadedCharacterPack
} from "../characters";

export interface LoadedCharacterAssets {
  pack: LoadedCharacterPack;
  spriteImage: HTMLImageElement;
}

export interface CharacterPackResolution extends LoadedCharacterAssets {
  loadedCharacterId: CharacterId;
  fallbackError: string | null;
}

export interface CharacterPackState {
  pack: LoadedCharacterPack | null;
  spriteImage: HTMLImageElement | null;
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

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.draggable = false;

    const cleanUp = () => {
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener("abort", handleAbort);
    };
    const handleAbort = () => {
      cleanUp();
      image.src = "";
      reject(new DOMException("Character sprite load aborted.", "AbortError"));
    };

    image.onload = () => {
      cleanUp();
      resolve(image);
    };
    image.onerror = () => {
      cleanUp();
      reject(new Error(`Could not load sprite image: ${url}`));
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    if (signal.aborted) {
      handleAbort();
      return;
    }
    image.src = url;
  });
}

export async function loadCharacterAssets(
  characterId: CharacterId,
  signal: AbortSignal
): Promise<LoadedCharacterAssets> {
  const entry = getCharacterPackEntry(characterId);
  const pack = await loadCharacterPack(entry.path, { signal });
  const spriteImage = await loadImage(pack.spriteUrl, signal);

  if (
    spriteImage.naturalWidth !== pack.definition.sprite.imageWidth
    || spriteImage.naturalHeight !== pack.definition.sprite.imageHeight
  ) {
    throw new Error(
      `Sprite dimensions are ${spriteImage.naturalWidth}×${spriteImage.naturalHeight}; `
      + `character.json declares ${pack.definition.sprite.imageWidth}×${pack.definition.sprite.imageHeight}.`
    );
  }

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
