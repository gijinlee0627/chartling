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

function statusLabel(
  hydrated: boolean,
  attached: boolean,
  status: TrackingUiStatus,
  hasTarget: boolean,
): { text: string; tone: "live" | "search" | "idle" | "error" } {
  if (!hydrated) return { text: "준비 중", tone: "idle" };
  if (!attached) return { text: "자유 이동", tone: "idle" };
  if (hasTarget) return { text: "추적 중", tone: "live" };
  if (status === "unsupported") return { text: "지원 안 됨", tone: "error" };
  if (status === "not-found") return { text: "캔들 없음", tone: "search" };
  return { text: "찾는 중", tone: "search" };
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

  const status = statusLabel(hydrated, settings.attached, trackingStatus, hasTarget);

  return (
    <section
      className={`control-panel${settings.controllerCollapsed ? " is-collapsed" : ""}`}
      style={{ left: settings.controllerPosition.x, top: settings.controllerPosition.y }}
      aria-label="Chartling 설정"
    >
      <div
        className="panel-header"
        onPointerDown={beginPanelDrag}
        onPointerMove={movePanel}
        onPointerUp={finishPanelDrag}
        onPointerCancel={finishPanelDrag}
      >
        <strong className="panel-title">Chartling</strong>
        <span className={`status-pill is-${status.tone}`} role="status">
          <span className="status-dot" aria-hidden="true" />
          {status.text}
        </span>
        <button
          type="button"
          className="icon-button collapse-button"
          aria-label={settings.controllerCollapsed ? "설정 펼치기" : "설정 접기"}
          aria-expanded={!settings.controllerCollapsed}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onToggleCollapsed}
        >
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path
              d={settings.controllerCollapsed ? "M3 4.5 6 7.5 9 4.5" : "M3 7.5 6 4.5 9 7.5"}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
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

          <div className="settings-list">
            <button
              type="button"
              role="switch"
              aria-checked={settings.attached}
              className="setting-row switch-row"
              onClick={onToggleAttachment}
            >
              <span className="setting-text">
                <span className="setting-label">자동 따라가기</span>
                <span className="setting-hint">최신 캔들에 붙어 움직여요</span>
              </span>
              <span className={`switch${settings.attached ? " is-on" : ""}`} aria-hidden="true">
                <span className="switch-knob" />
              </span>
            </button>

            <label className="setting-row range-row">
              <span className="setting-label">크기</span>
              <input
                type="range"
                min={CHARACTER_SCALE_MIN}
                max={CHARACTER_SCALE_MAX}
                step={CHARACTER_SCALE_STEP}
                value={settings.scale}
                onChange={(event) => onScaleChange(Number(event.target.value))}
              />
              <output className="setting-value">{formatMultiplier(settings.scale)}</output>
            </label>

            <label className="setting-row range-row">
              <span className="setting-label">속도</span>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.1"
                value={settings.speed}
                onChange={(event) => onSpeedChange(Number(event.target.value))}
              />
              <output className="setting-value">{formatMultiplier(settings.speed)}</output>
            </label>
          </div>

          <div className="panel-footer">
            <button
              type="button"
              className="text-button"
              aria-pressed={!settings.characterVisible}
              onClick={onToggleCharacter}
            >
              {settings.characterVisible ? "펫 숨기기" : "펫 보이기"}
            </button>
            <button
              type="button"
              className={`text-button${settings.debug ? " is-on" : ""}`}
              aria-pressed={settings.debug}
              onClick={onToggleDebug}
            >
              디버그
            </button>
            {settings.debug && onCapture && (
              <button
                type="button"
                className="text-button"
                disabled={captureState === "busy"}
                onClick={onCapture}
                title="차트 픽셀과 탐지 결과를 진단용 파일로 저장합니다"
              >
                {captureState === "busy"
                  ? "저장 중…"
                  : captureState === "done"
                    ? "저장됨 ✓"
                    : captureState === "error"
                      ? "저장 실패"
                      : "진단 캡처"}
              </button>
            )}
          </div>

          {settings.debug && (
            <div className="debug-summary">
              <span>{adapterName ?? "차트 없음"}</span>
              <span>
                {trackingDirection === "up" ? "상승" : trackingDirection === "down" ? "하락" : "—"}
                {hasTarget ? ` · ${Math.round(trackingConfidence * 100)}%` : ""}
              </span>
            </div>
          )}

          {loadError && <div className="error-message" role="alert">{loadError}</div>}
          <p className="safety-note">시각 효과 전용 · 투자 조언이 아닙니다</p>
        </div>
      )}
    </section>
  );
}
