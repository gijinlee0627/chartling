import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { CharacterId } from "../characters";
import {
  CHARACTER_SCALE_MAX,
  CHARACTER_SCALE_MIN,
  CHARACTER_SCALE_STEP,
  type CompanionMode,
  type CompanionSettings,
  type Point
} from "../storage/settings";
import { CharacterSelector } from "./CharacterSelector";
import { ModeSelector } from "./ModeSelector";

export type TrackingUiStatus = "paused" | "scanning" | "tracking" | "not-found" | "unsupported";

interface ControlPanelProps {
  settings: CompanionSettings;
  hydrated: boolean;
  hasTarget: boolean;
  trackingStatus: TrackingUiStatus;
  trackingConfidence: number;
  trackingDirection: "up" | "down" | "unknown" | null;
  adapterName: string | null;
  characterLoading: boolean;
  loadedCharacterId: CharacterId | null;
  loadError: string | null;
  onCharacterChange: (characterId: CharacterId) => void;
  onModeChange: (mode: CompanionMode) => void;
  onToggleAttachment: () => void;
  onToggleCharacter: () => void;
  onToggleDebug: () => void;
  /** Saves a diagnostic capture of the page's charts (shown in DEBUG only). */
  onCapture?: () => void;
  captureState?: "idle" | "busy" | "done" | "error";
  onToggleCollapsed: () => void;
  onScaleChange: (scale: number) => void;
  onSpeedChange: (speed: number) => void;
  onPanelMove: (position: Point) => void;
}

interface DragState {
  pointerId: number;
  pointerX: number;
  pointerY: number;
  panelX: number;
  panelY: number;
  panelWidth: number;
  panelHeight: number;
}

function formatMultiplier(value: number): string {
  return `${Number(value.toFixed(2))}×`;
}

function trackingLabel(status: TrackingUiStatus, hasTarget: boolean): string {
  if (hasTarget) return "LATEST CANDLE BODY LOCKED";
  if (status === "paused") return "AUTO FOLLOW PAUSED";
  if (status === "scanning") return "SCANNING CHART";
  if (status === "unsupported") return "CHART READ NOT SUPPORTED";
  return "CANDLE BODY NOT FOUND";
}

export function ControlPanel({
  settings,
  hydrated,
  hasTarget,
  trackingStatus,
  trackingConfidence,
  trackingDirection,
  adapterName,
  characterLoading,
  loadedCharacterId,
  loadError,
  onCharacterChange,
  onModeChange,
  onToggleAttachment,
  onToggleCharacter,
  onToggleDebug,
  onCapture,
  captureState = "idle",
  onToggleCollapsed,
  onScaleChange,
  onSpeedChange,
  onPanelMove
}: ControlPanelProps) {
  const drag = useRef<DragState | null>(null);

  const beginPanelDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const panel = event.currentTarget.parentElement;
    if (!panel) return;

    const bounds = panel.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      pointerX: event.clientX,
      pointerY: event.clientY,
      panelX: settings.controllerPosition.x,
      panelY: settings.controllerPosition.y,
      panelWidth: bounds.width,
      panelHeight: bounds.height
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const movePanel = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;

    const maxX = Math.max(4, window.innerWidth - state.panelWidth - 4);
    const maxY = Math.max(4, window.innerHeight - state.panelHeight - 4);
    onPanelMove({
      x: Math.round(Math.min(maxX, Math.max(4, state.panelX + event.clientX - state.pointerX))),
      y: Math.round(Math.min(maxY, Math.max(4, state.panelY + event.clientY - state.pointerY)))
    });
  };

  const finishPanelDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <section
      className={`control-panel${settings.controllerCollapsed ? " is-collapsed" : ""}`}
      style={{ left: settings.controllerPosition.x, top: settings.controllerPosition.y }}
      aria-label="Chartling controls"
    >
      <div
        className="panel-header"
        onPointerDown={beginPanelDrag}
        onPointerMove={movePanel}
        onPointerUp={finishPanelDrag}
        onPointerCancel={finishPanelDrag}
      >
        <div className="brand-mark" aria-hidden="true">
          <span className="brand-eye" />
          <span className="brand-eye" />
        </div>
        <div className="panel-title-wrap">
          <strong className="panel-title">CHARTLING</strong>
          <span className="panel-subtitle">
            {!hydrated
              ? "WAKING UP…"
              : settings.attached
                ? hasTarget ? "AUTO MAGNET LOCKED" : "AUTO SEARCHING…"
                : "FREE ROAM"}
          </span>
        </div>
        <button
          type="button"
          className="icon-button collapse-button"
          aria-label={settings.controllerCollapsed ? "Expand controls" : "Collapse controls"}
          aria-expanded={!settings.controllerCollapsed}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onToggleCollapsed}
        >
          {settings.controllerCollapsed ? "+" : "−"}
        </button>
      </div>

      {!settings.controllerCollapsed && (
        <div className="panel-body">
          <CharacterSelector
            value={settings.characterId}
            loadedCharacterId={loadedCharacterId}
            loading={characterLoading}
            disabled={!hydrated}
            onChange={onCharacterChange}
          />

          <ModeSelector value={settings.mode} onChange={onModeChange} />

          <div
            className="target-status"
            data-ready={hasTarget ? "true" : "false"}
            data-state={trackingStatus}
          >
            <span className="status-pixel" aria-hidden="true" />
            <span>{trackingLabel(trackingStatus, hasTarget)}</span>
            {hasTarget && (
              <output className="tracking-confidence">
                {Math.round(trackingConfidence * 100)}%
              </output>
            )}
          </div>

          <div className="tracking-detail">
            <span>{adapterName ?? "VISIBLE CHART"}</span>
            <span>
              {trackingDirection === "up" ? "BULL BODY" : trackingDirection === "down" ? "BEAR BODY" : "WICKS IGNORED"}
            </span>
          </div>

          <div className="target-actions auto-target-actions">
            <button
              type="button"
              className={`action-button attach-button auto-follow-button${settings.attached ? " is-attached" : ""}`}
              aria-pressed={settings.attached}
              onClick={onToggleAttachment}
            >
              <span aria-hidden="true">{settings.attached ? "◆" : "◇"}</span>
              {settings.attached ? "AUTO FOLLOW · ON" : "AUTO FOLLOW · OFF"}
            </button>
          </div>

          <div className="tuning-grid">
            <label className="range-control">
              <span className="range-label">
                <span>SCALE</span>
                <output>{formatMultiplier(settings.scale)}</output>
              </span>
              <input
                type="range"
                min={CHARACTER_SCALE_MIN}
                max={CHARACTER_SCALE_MAX}
                step={CHARACTER_SCALE_STEP}
                value={settings.scale}
                onChange={(event) => onScaleChange(Number(event.target.value))}
              />
            </label>
            <label className="range-control">
              <span className="range-label">
                <span>SPEED</span>
                <output>{formatMultiplier(settings.speed)}</output>
              </span>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.1"
                value={settings.speed}
                onChange={(event) => onSpeedChange(Number(event.target.value))}
              />
            </label>
          </div>

          <div className="utility-row">
            <button
              type="button"
              className={`utility-button${settings.debug ? " is-on" : ""}`}
              aria-pressed={settings.debug}
              onClick={onToggleDebug}
            >
              <span className="toggle-pixel" aria-hidden="true" />
              DEBUG
            </button>
            <button
              type="button"
              className={`utility-button${!settings.characterVisible ? " is-on" : ""}`}
              aria-pressed={!settings.characterVisible}
              onClick={onToggleCharacter}
            >
              <span aria-hidden="true">{settings.characterVisible ? "◉" : "○"}</span>
              {settings.characterVisible ? "HIDE PET" : "SHOW PET"}
            </button>
          </div>

          {settings.debug && onCapture && (
            <div className="utility-row">
              <button
                type="button"
                className="utility-button"
                disabled={captureState === "busy"}
                onClick={onCapture}
                title="Save the chart pixels and detection result to a local file for diagnosis"
              >
                <span aria-hidden="true">⬇</span>
                {captureState === "busy"
                  ? "CAPTURING…"
                  : captureState === "done"
                    ? "SAVED ✓"
                    : captureState === "error"
                      ? "CAPTURE FAILED"
                      : "CAPTURE"}
              </button>
            </div>
          )}

          {loadError && <div className="error-message" role="alert">{loadError}</div>}
          <p className="safety-note">Visual companion only · No trading actions or advice</p>
        </div>
      )}
    </section>
  );
}
