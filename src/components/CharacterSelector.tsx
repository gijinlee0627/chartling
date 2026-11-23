import { useEffect, useRef } from "react";
import {
  BUNDLED_CHARACTER_PACKS,
  CHARACTER_PACK_CATALOG,
  decodeBundledSprite,
  type CharacterId
} from "../characters";

interface CharacterSelectorProps {
  value: CharacterId;
  loadedCharacterId: CharacterId | null;
  loading: boolean;
  disabled?: boolean;
  onChange: (characterId: CharacterId) => void;
}

const THUMB_SIZE = 36;

/** Draws the first idle frame of a bundled sprite sheet into a small canvas. */
function SpriteThumb({ characterId }: { characterId: CharacterId }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    void decodeBundledSprite(characterId).then((bitmap) => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (cancelled || !canvas || !context) {
        bitmap.close();
        return;
      }
      const sprite = (BUNDLED_CHARACTER_PACKS[characterId].definition as {
        sprite?: { frameWidth?: number; frameHeight?: number };
      }).sprite;
      const frameWidth = sprite?.frameWidth ?? 96;
      const frameHeight = sprite?.frameHeight ?? 96;
      const ratio = Math.max(1, Math.round(window.devicePixelRatio || 1));
      canvas.width = THUMB_SIZE * ratio;
      canvas.height = THUMB_SIZE * ratio;
      context.imageSmoothingEnabled = false;
      context.drawImage(bitmap, 0, 0, frameWidth, frameHeight, 0, 0, canvas.width, canvas.height);
      bitmap.close();
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [characterId]);
  return <canvas ref={canvasRef} className="skin-thumb" aria-hidden="true" />;
}

export function CharacterSelector({
  value,
  loadedCharacterId,
  loading,
  disabled = false,
  onChange
}: CharacterSelectorProps) {
  const fallback = !loading && loadedCharacterId !== null && loadedCharacterId !== value;

  return (
    <div className="skin-options" role="group" aria-label="캐릭터 선택">
      {CHARACTER_PACK_CATALOG.map((entry) => {
        const active = entry.id === value;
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
            <SpriteThumb characterId={entry.id} />
            <span className="skin-name">{entry.koLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
