export const CHARACTER_IDS = ["default", "cat", "guinea-pig", "dog"] as const;

export type CharacterId = (typeof CHARACTER_IDS)[number];

export interface CharacterPackCatalogEntry {
  readonly id: CharacterId;
  readonly label: string;
  readonly shortLabel: string;
  /** Korean display name used by the controller. */
  readonly koLabel: string;
  readonly glyph: string;
  readonly path: string;
}

export const CHARACTER_PACK_CATALOG: readonly CharacterPackCatalogEntry[] = [
  {
    id: "default",
    label: "Pip",
    shortLabel: "PIP",
    koLabel: "기본",
    glyph: "◆",
    path: "characters/default"
  },
  {
    id: "cat",
    label: "Cat",
    shortLabel: "CAT",
    koLabel: "고양이",
    glyph: "▲",
    path: "characters/cat"
  },
  {
    id: "guinea-pig",
    label: "Guinea pig",
    shortLabel: "GUINEA",
    koLabel: "기니피그",
    glyph: "●",
    path: "characters/guinea-pig"
  },
  {
    id: "dog",
    label: "Dog",
    shortLabel: "DOG",
    koLabel: "강아지",
    glyph: "■",
    path: "characters/dog"
  }
] as const;

const CHARACTER_PACK_BY_ID: Readonly<Record<CharacterId, CharacterPackCatalogEntry>> =
  Object.fromEntries(CHARACTER_PACK_CATALOG.map((entry) => [entry.id, entry])) as Record<
    CharacterId,
    CharacterPackCatalogEntry
  >;

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === "string" && CHARACTER_IDS.some((id) => id === value);
}

/** Resolve only a previously validated ID; user-provided strings never become paths. */
export function getCharacterPackEntry(id: CharacterId): CharacterPackCatalogEntry {
  return CHARACTER_PACK_BY_ID[id];
}
