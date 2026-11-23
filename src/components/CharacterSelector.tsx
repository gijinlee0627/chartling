import { useMemo } from "react";
import {
  CHARACTER_PACK_CATALOG,
  resolveCharacterAssetUrl,
  resolveCharacterDefinitionUrl,
  type CharacterId
} from "../characters";

interface CharacterSelectorProps {
  value: CharacterId;
  loadedCharacterId: CharacterId | null;
  loading: boolean;
  disabled?: boolean;
  onChange: (characterId: CharacterId) => void;
}

/** First idle frame of each bundled sprite sheet, used as a thumbnail. */
function useSpriteThumbnails(): Partial<Record<CharacterId, string>> {
  return useMemo(() => {
    const urls: Partial<Record<CharacterId, string>> = {};
    for (const entry of CHARACTER_PACK_CATALOG) {
      try {
        urls[entry.id] = resolveCharacterAssetUrl(
          resolveCharacterDefinitionUrl(entry.path),
          "sprite.png"
        );
      } catch {
        // Without an extension runtime the glyph fallback is shown.
      }
    }
    return urls;
  }, []);
}

export function CharacterSelector({
  value,
  loadedCharacterId,
  loading,
  disabled = false,
  onChange
}: CharacterSelectorProps) {
  const thumbnails = useSpriteThumbnails();
  const fallback = !loading && loadedCharacterId !== null && loadedCharacterId !== value;

  return (
    <div className="skin-options" role="group" aria-label="캐릭터 선택">
      {CHARACTER_PACK_CATALOG.map((entry) => {
        const active = entry.id === value;
        const thumbnail = thumbnails[entry.id];
        return (
          <button
            key={entry.id}
            type="button"
            className={`skin-button${active ? " is-active" : ""}${active && loading ? " is-loading" : ""}`}
            aria-label={`${entry.koLabel} 캐릭터 사용`}
            aria-pressed={active}
            data-character-id={entry.id}
            disabled={disabled}
            title={active && fallback ? "불러오기에 실패해 기본 캐릭터를 표시합니다" : entry.koLabel}
            onClick={() => onChange(entry.id)}
          >
            <span
              className="skin-thumb"
              aria-hidden="true"
              style={thumbnail ? { backgroundImage: `url("${thumbnail}")` } : undefined}
            >
              {!thumbnail && entry.glyph}
            </span>
            <span className="skin-name">{entry.koLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
