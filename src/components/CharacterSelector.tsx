import {
  CHARACTER_PACK_CATALOG,
  getCharacterPackEntry,
  type CharacterId
} from "../characters";

interface CharacterSelectorProps {
  value: CharacterId;
  loadedCharacterId: CharacterId | null;
  loading: boolean;
  disabled?: boolean;
  onChange: (characterId: CharacterId) => void;
}

export function CharacterSelector({
  value,
  loadedCharacterId,
  loading,
  disabled = false,
  onChange
}: CharacterSelectorProps) {
  const selected = getCharacterPackEntry(value);
  const status = loading
    ? `LOADING ${selected.shortLabel}`
    : loadedCharacterId && loadedCharacterId !== value
      ? `${getCharacterPackEntry(loadedCharacterId).shortLabel} FALLBACK`
      : `${selected.shortLabel} READY`;

  return (
    <div className="skin-selector">
      <div className="skin-selector-heading">
        <span>COMPANION SKIN</span>
        <output aria-live="polite">{status}</output>
      </div>
      <div className="skin-options" role="group" aria-label="Companion skin">
        {CHARACTER_PACK_CATALOG.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`skin-button${entry.id === value ? " is-active" : ""}`}
            aria-label={`Use ${entry.label} skin`}
            aria-pressed={entry.id === value}
            data-character-id={entry.id}
            disabled={disabled}
            onClick={() => onChange(entry.id)}
          >
            <span className="skin-glyph" aria-hidden="true">{entry.glyph}</span>
            <span>{entry.shortLabel}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
