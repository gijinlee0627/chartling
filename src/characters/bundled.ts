/**
 * Character packs bundled into the content script.
 *
 * Loading `chrome-extension://` URLs from a content script is refused on
 * pages with strict isolation policies (YouTube logs "Unsafe attempt to load
 * URL ..."). Image elements and CSS backgrounds are also subject to each
 * page's CSP. Shipping the definitions as modules and decoding the sprite
 * bytes with `createImageBitmap` involves no URL load at all, so the pet
 * works identically on every site.
 */
import type { CharacterId } from "./catalog";
import catDefinition from "../../public/characters/cat/character.json";
import defaultDefinition from "../../public/characters/default/character.json";
import dogDefinition from "../../public/characters/dog/character.json";
import guineaPigDefinition from "../../public/characters/guinea-pig/character.json";
import catSprite from "../../public/characters/cat/sprite.png?inline";
import defaultSprite from "../../public/characters/default/sprite.png?inline";
import dogSprite from "../../public/characters/dog/sprite.png?inline";
import guineaPigSprite from "../../public/characters/guinea-pig/sprite.png?inline";

interface BundledCharacterPack {
  readonly definition: unknown;
  /** `data:image/png;base64,...` */
  readonly spriteDataUrl: string;
}

export const BUNDLED_CHARACTER_PACKS: Readonly<Record<CharacterId, BundledCharacterPack>> = {
  default: { definition: defaultDefinition, spriteDataUrl: defaultSprite },
  cat: { definition: catDefinition, spriteDataUrl: catSprite },
  "guinea-pig": { definition: guineaPigDefinition, spriteDataUrl: guineaPigSprite },
  dog: { definition: dogDefinition, spriteDataUrl: dogSprite },
};

/** Decodes a bundled sprite sheet without any network or CSP-governed load. */
export async function decodeBundledSprite(characterId: CharacterId): Promise<ImageBitmap> {
  const dataUrl = BUNDLED_CHARACTER_PACKS[characterId].spriteDataUrl;
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return createImageBitmap(new Blob([bytes], { type: "image/png" }));
}
