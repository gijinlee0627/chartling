import type { CompanionMode } from "../storage/settings";

const MODES: ReadonlyArray<{ value: CompanionMode; label: string; glyph: string }> = [
  { value: "long", label: "LONG", glyph: "↑" },
  { value: "idle", label: "멈춤", glyph: "·" },
  { value: "short", label: "SHORT", glyph: "↓" }
];

interface ModeSelectorProps {
  value: CompanionMode;
  onChange: (mode: CompanionMode) => void;
}

export function ModeSelector({ value, onChange }: ModeSelectorProps) {
  return (
    <div className="mode-selector" role="radiogroup" aria-label="캐릭터 동작">
      {MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          role="radio"
          aria-checked={value === mode.value}
          className={`mode-button mode-${mode.value}${value === mode.value ? " is-active" : ""}`}
          onClick={() => onChange(mode.value)}
        >
          <span className="mode-glyph" aria-hidden="true">{mode.glyph}</span>
          {mode.label}
        </button>
      ))}
    </div>
  );
}
