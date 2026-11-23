import { isTopmostAt } from "./visibility";
import {
  createCandleTargetFromBodyRect,
  type AutomaticCandleTargetSnapshot,
} from "./CanvasCandleTargetProvider";

export const FRAME_TARGET_MESSAGE_TYPE = "chartling-frame-target-v1";
export const FRAME_TARGET_CONTROL_MESSAGE_TYPE = "chartling-frame-target-control-v1";
export const FRAME_TARGET_STALE_AFTER_MS = 2_000;

export interface FrameTargetEnvelope {
  readonly type: typeof FRAME_TARGET_MESSAGE_TYPE;
  readonly snapshot: AutomaticCandleTargetSnapshot;
  readonly scrollX: number;
  readonly scrollY: number;
}

export interface FrameTargetControlEnvelope {
  readonly type: typeof FRAME_TARGET_CONTROL_MESSAGE_TYPE;
  readonly enabled: boolean;
}

/** The one child frame currently trusted by the top-level overlay. */
export interface ActiveFrameTargetEnvelope {
  readonly envelope: FrameTargetEnvelope;
  readonly source: Window;
  readonly receivedAt: number;
}

export function createFrameTargetControlEnvelope(
  enabled: boolean,
): FrameTargetControlEnvelope {
  return { type: FRAME_TARGET_CONTROL_MESSAGE_TYPE, enabled };
}

export function isFrameTargetControlEnvelope(
  value: unknown,
): value is FrameTargetControlEnvelope {
  return isObject(value)
    && value.type === FRAME_TARGET_CONTROL_MESSAGE_TYPE
    && typeof value.enabled === "boolean";
}

export function createFrameTargetEnvelope(
  snapshot: AutomaticCandleTargetSnapshot,
  frameWindow: Window & typeof globalThis,
): FrameTargetEnvelope {
  return {
    type: FRAME_TARGET_MESSAGE_TYPE,
    snapshot,
    scrollX: finiteOrZero(frameWindow.scrollX),
    scrollY: finiteOrZero(frameWindow.scrollY),
  };
}

export function isFrameTargetEnvelope(value: unknown): value is FrameTargetEnvelope {
  if (!isObject(value) || value.type !== FRAME_TARGET_MESSAGE_TYPE) return false;
  if (!isAutomaticTargetSnapshot(value.snapshot)) return false;
  return Number.isFinite(value.scrollX)
    && Number.isFinite(value.scrollY);
}

/**
 * Converts a child-frame page-space snapshot into top-level page coordinates.
 * The parent validates the message source against a live iframe before calling
 * this function; no cross-origin frame DOM is read here.
 */
export function projectFrameTargetEnvelope(
  envelope: FrameTargetEnvelope,
  source: Window,
  parentDocument: Document,
  parentWindow: Window & typeof globalThis,
): AutomaticCandleTargetSnapshot | null {
  const frame = [...parentDocument.querySelectorAll("iframe")]
    .find((candidate) => candidate.contentWindow === source);
  if (!frame) return null;

  const frameRect = frame.getBoundingClientRect();
  // Upbit keeps its TradingView iframe mounted under display:none when the
  // basic chart is selected. Its child can still report old candle geometry;
  // projecting a zero-size frame would move that geometry to the page origin.
  if (!(frameRect.width > 0 && frameRect.height > 0)) return null;
  const frameStyle = parentWindow.getComputedStyle?.(frame);
  if (frameStyle?.visibility === "hidden" || frameStyle?.visibility === "collapse") {
    return null;
  }
  // `getBoundingClientRect()` includes an iframe's CSS transform and border,
  // while child page coordinates are measured in the untransformed content
  // viewport. Project the child body through that scale and start it after the
  // transformed border edge. This remains 1:1 for ordinary iframes.
  const scaleX = frameAxisScale(frameRect.width, frame.offsetWidth);
  const scaleY = frameAxisScale(frameRect.height, frame.offsetHeight);
  const contentPageX = frameRect.left
    + finiteOrZero(parentWindow.scrollX)
    + finiteOrZero(frame.clientLeft) * scaleX;
  const contentPageY = frameRect.top
    + finiteOrZero(parentWindow.scrollY)
    + finiteOrZero(frame.clientTop) * scaleY;
  const snapshot = envelope.snapshot;
  const projectChildPageRect = (
    rect: NonNullable<AutomaticCandleTargetSnapshot["bodyRect"]>,
  ) => ({
    x: contentPageX + (rect.x - envelope.scrollX) * scaleX,
    y: contentPageY + (rect.y - envelope.scrollY) * scaleY,
    width: rect.width * scaleX,
    height: rect.height * scaleY,
  });
  const bodyRect = snapshot.bodyRect
    ? projectChildPageRect(snapshot.bodyRect)
    : null;
  const surfaceRect = snapshot.surfaceRect
    ? projectChildPageRect(snapshot.surfaceRect)
    : null;
  // Never project target.center independently. The filled body rectangle is
  // the authoritative geometry, so the horizontal center and top/bottom
  // sockets cannot drift apart during frame scaling or stale-script handoff.
  const target = bodyRect ? createCandleTargetFromBodyRect(bodyRect) : null;
  // A preloaded chart frame can sit behind another panel (Binance keeps one
  // under its trades list). Accept its candle only where the frame is the
  // topmost element the user actually sees.
  if (
    target
    && !isTopmostAt(
      parentDocument,
      target.center.x - finiteOrZero(parentWindow.scrollX),
      target.center.y - finiteOrZero(parentWindow.scrollY),
      (element) => element === frame,
    )
  ) return null;

  return {
    ...snapshot,
    adapterName: snapshot.adapterName
      ? `${snapshot.adapterName}/iframe`
      : "generic-canvas-2d/iframe",
    target,
    bodyRect,
    surfaceRect,
  };
}

/**
 * Keeps one embedded chart authoritative at a time.
 *
 * The reporting frame runs its own temporal stabilizer, so the parent trusts
 * every update from the active frame, including a reported loss. Another
 * frame may take over only after the active one has gone silent for
 * `staleAfterMs`, which stops two charts from fighting over the character.
 */
export function reconcileFrameTargetEnvelope(
  current: ActiveFrameTargetEnvelope | null,
  envelope: FrameTargetEnvelope,
  source: Window,
  parentDocument: Document,
  parentWindow: Window & typeof globalThis,
  now: number,
  staleAfterMs = FRAME_TARGET_STALE_AFTER_MS,
): ActiveFrameTargetEnvelope | null {
  const candidate = projectFrameTargetEnvelope(envelope, source, parentDocument, parentWindow);
  const candidateHasTarget = Boolean(candidate?.target && candidate.bodyRect);
  const fromActive = current?.source === source;

  if (fromActive) {
    return candidateHasTarget ? { envelope, source, receivedAt: now } : null;
  }
  if (!candidateHasTarget) return current;
  if (!current || now - current.receivedAt > staleAfterMs) {
    return { envelope, source, receivedAt: now };
  }
  return current;
}

/** A direct page canvas wins when both surfaces report a candle. */
export function chooseAutomaticCandleTarget(
  providerSnapshot: AutomaticCandleTargetSnapshot,
  frameSnapshot: AutomaticCandleTargetSnapshot | null,
  enabled: boolean,
): AutomaticCandleTargetSnapshot {
  if (!enabled || providerSnapshot.target) return providerSnapshot;
  return frameSnapshot?.target ? frameSnapshot : providerSnapshot;
}

function frameAxisScale(renderedSize: number, layoutSize: number): number {
  return Number.isFinite(renderedSize)
      && renderedSize > 0
      && Number.isFinite(layoutSize)
      && layoutSize > 0
    ? renderedSize / layoutSize
    : 1;
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null;
}

function isAutomaticTargetSnapshot(
  value: unknown,
): value is AutomaticCandleTargetSnapshot {
  if (!isObject(value)) return false;
  if (![
    "paused",
    "scanning",
    "tracking",
    "not-found",
    "unsupported",
  ].includes(value.status)) return false;
  if (!Number.isFinite(value.confidence)
    || value.confidence < 0
    || value.confidence > 1) return false;
  if (value.adapterName !== null && typeof value.adapterName !== "string") {
    return false;
  }
  if (value.direction !== null
    && !["up", "down", "unknown"].includes(value.direction)) return false;

  const hasTarget = value.target !== null;
  const hasBodyRect = value.bodyRect !== null;
  if (hasTarget !== hasBodyRect) return false;
  if (value.surfaceRect !== undefined && value.surfaceRect !== null) {
    if (!hasTarget || !isPageRect(value.surfaceRect)) return false;
  }
  if (!hasTarget) return true;
  if (!isObject(value.target)
    || value.target.coordinateSpace !== "page"
    || !isObject(value.target.center)
    || !isFiniteNumber(value.target.center.x)
    || !isFiniteNumber(value.target.center.y)
    || !isPositiveNumber(value.target.height)) return false;
  if (!isPageRect(value.bodyRect)) return false;
  return true;
}

function isPageRect(value: unknown): value is NonNullable<
  AutomaticCandleTargetSnapshot["bodyRect"]
> {
  return isObject(value)
    && isFiniteNumber(value.x)
    && isFiniteNumber(value.y)
    && isPositiveNumber(value.width)
    && isPositiveNumber(value.height);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}
