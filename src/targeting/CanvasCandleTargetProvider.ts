import type { CandleTarget, CandleTargetProvider } from "../types";
import {
  detectLatestCandleBody,
  type BitmapRect,
  type CandleDirection,
  type CanvasCandleDetection,
  type CanvasCandleDetectorOptions,
} from "./canvasCandleDetector";
import { isCanvasVisibleAt } from "./visibility";

export type AutomaticCandleTargetStatus =
  | "paused"
  | "scanning"
  | "tracking"
  | "not-found"
  | "unsupported";

/** The detected filled candle body in page-space CSS pixels. */
export interface PageSpaceCandleBodyRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface AutomaticCandleTargetSnapshot {
  readonly status: AutomaticCandleTargetStatus;
  readonly target: CandleTarget | null;
  readonly confidence: number;
  readonly adapterName: string | null;
  readonly bodyRect: PageSpaceCandleBodyRect | null;
  /** Safe selected plot surface in page-space CSS pixels, when known. */
  readonly surfaceRect?: PageSpaceCandleBodyRect | null;
  readonly direction: CandleDirection | null;
}

export type AutomaticCandleTargetListener = (
  snapshot: AutomaticCandleTargetSnapshot,
) => void;

export type ProviderDetectorOptions = Omit<
  CanvasCandleDetectorOptions,
  "devicePixelRatio" | "searchRegion" | "trackedBodyRect"
>;

export interface CanvasCandleTargetProviderOptions {
  /** Extension host to exclude explicitly in addition to normal Shadow DOM isolation. */
  readonly overlayHost?: HTMLElement | null;
  /** Active-canvas polling interval while a candle is tracked. */
  readonly scanIntervalMs?: number;
  /** Candidate rediscovery interval for SPA chart replacement. */
  readonly discoveryIntervalMs?: number;
  /** Polling interval while no candle is visible. */
  readonly notFoundScanIntervalMs?: number;
  readonly maxCandidateCanvases?: number;
  /** Upper bound for pixels sent to the CPU detector in one canvas read. */
  readonly maxReadPixels?: number;
  /** Extra detector tuning (DPR and search bounds are owned by the provider). */
  readonly detectorOptions?: ProviderDetectorOptions;
  /** Dependency-injection seam used by tests and non-top-level documents. */
  readonly document?: Document;
}

export type BinanceCanvasLayerKind =
  | "original-price-scene"
  | "tradingview-price-pane"
  | "non-data"
  | "other";

export interface CanvasRoleEvidence {
  readonly priceSeriesHint: boolean;
  readonly indicatorHint: boolean;
  readonly nonDataLayerHint: boolean;
}

export interface ProjectedDetection {
  readonly target: CandleTarget;
  readonly bodyRect: PageSpaceCandleBodyRect;
  readonly surfaceRect: PageSpaceCandleBodyRect;
}

interface CanvasCandidate {
  readonly canvas: HTMLCanvasElement;
  readonly score: number;
  readonly isPriceLayer: boolean;
  /** Visible canvas area as a fraction of the viewport. */
  readonly areaRatio: number;
  /**
   * Every visible canvas stacked at the same place in the same chart widget,
   * in paint order (the candidate included). Charts often paint history and
   * the live candles on different layers; reading the composite sees what
   * the user sees.
   */
  layers: HTMLCanvasElement[];
}

interface CanvasReading {
  readonly canvas: HTMLCanvasElement;
  readonly bitmapWidth: number;
  readonly bitmapHeight: number;
  /** Body rectangle in full source-bitmap pixels. */
  readonly rect: BitmapRect;
  /** Candle pitch in full source-bitmap pixels (0 when unknown). */
  readonly pitch: number;
  readonly confidence: number;
  readonly direction: CandleDirection;
  readonly rank: number;
}

const ADAPTER_NAME = "generic-canvas-2d";
const DEFAULT_SCAN_INTERVAL_MS = 250;
const DEFAULT_NOT_FOUND_INTERVAL_MS = 700;
const DEFAULT_DISCOVERY_INTERVAL_MS = 3_000;
const DEFAULT_MAX_CANDIDATES = 6;
const DEFAULT_MAX_READ_PIXELS = 2_500_000;
const MIN_VISIBLE_WIDTH = 120;
const MIN_VISIBLE_HEIGHT = 60;
const MIN_COMPACT_PRICE_PANE_HEIGHT = 32;
const HORIZONTAL_CONTEXT_START_RATIO = 0.25;
const TARGET_EPSILON_CSS_PX = 0.25;
const MIN_RANK = 0.5;
const MIN_CHART_ASPECT = 0.9;
const ACTIVE_CANVAS_RANK_BONUS = 0.08;

const INITIAL_SNAPSHOT: AutomaticCandleTargetSnapshot = {
  status: "scanning",
  target: null,
  confidence: 0,
  adapterName: ADAPTER_NAME,
  bodyRect: null,
  surfaceRect: null,
  direction: null,
};

const PAUSED_SNAPSHOT: AutomaticCandleTargetSnapshot = {
  ...INITIAL_SNAPSHOT,
  status: "paused",
};

const NOT_FOUND_SNAPSHOT: AutomaticCandleTargetSnapshot = {
  ...INITIAL_SNAPSHOT,
  status: "not-found",
};

/* ------------------------------------------------------------------------ */
/* Temporal stabilizer                                                      */
/* ------------------------------------------------------------------------ */

export interface TrackObservation<K> {
  /** Identity of the source surface (the canvas). */
  readonly source: K;
  readonly bitmapWidth: number;
  readonly bitmapHeight: number;
  readonly rect: BitmapRect;
  readonly pitch: number;
  readonly confidence: number;
}

export type TrackDecision = "accept" | "hold" | "drop" | "none";

export interface CandleTrackStabilizerOptions {
  /** Consecutive agreeing observations required for a discontinuous jump. */
  readonly confirmations?: number;
  /** Consecutive misses tolerated before the target is dropped. */
  readonly missTolerance?: number;
}

/**
 * Decides when a new detection replaces the tracked candle.
 *
 * Normal live evolution is accepted immediately: the same candle changing
 * height, or the series advancing to the next slot(s) on the right. Any other
 * jump (a move to the left, a far jump, a different canvas) must be observed
 * consistently on consecutive scans before it is accepted. That suppresses
 * single-frame glitches without ever locking onto a wrong target: a stable
 * new answer always wins within a few scans.
 */
export class CandleTrackStabilizer<K> {
  private readonly confirmations: number;
  private readonly missTolerance: number;
  private current: TrackObservation<K> | null = null;
  private pending: TrackObservation<K> | null = null;
  private pendingCount = 0;
  private misses = 0;

  constructor(options: CandleTrackStabilizerOptions = {}) {
    this.confirmations = Math.max(1, Math.floor(options.confirmations ?? 3));
    this.missTolerance = Math.max(0, Math.floor(options.missTolerance ?? 2));
  }

  get tracked(): TrackObservation<K> | null {
    return this.current;
  }

  reset(): void {
    this.current = null;
    this.pending = null;
    this.pendingCount = 0;
    this.misses = 0;
  }

  observe(next: TrackObservation<K> | null): TrackDecision {
    if (!next) {
      this.pending = null;
      this.pendingCount = 0;
      if (!this.current) return "none";
      this.misses += 1;
      if (this.misses <= this.missTolerance) return "hold";
      this.current = null;
      return "drop";
    }
    this.misses = 0;

    if (!this.current || this.isContinuation(this.current, next)) {
      this.commit(next);
      return "accept";
    }

    this.pendingCount = this.pending && sameSlot(this.pending, next) ? this.pendingCount + 1 : 1;
    this.pending = next;
    if (this.pendingCount >= this.confirmations) {
      this.commit(next);
      return "accept";
    }
    return "hold";
  }

  private commit(next: TrackObservation<K>): void {
    this.current = next;
    this.pending = null;
    this.pendingCount = 0;
  }

  private isContinuation(current: TrackObservation<K>, next: TrackObservation<K>): boolean {
    if (current.source !== next.source) return false;
    const previous = scaleRect(current, next.bitmapWidth, next.bitmapHeight);
    if (!previous) return false;
    return isPlausibleCandleContinuation(previous, next.rect, next.pitch || current.pitch)
      && isVerticallyContinuous(previous, next.rect, next.pitch || current.pitch, next.bitmapHeight);
  }
}

/**
 * A live candle keeps its open edge while its close moves, and the next
 * candle opens next to the previous close. A shape far above or below
 * (a volume bar, a price label) is not a continuation.
 */
export function isVerticallyContinuous(
  previous: BitmapRect,
  next: BitmapRect,
  pitch: number,
  bitmapHeight: number,
): boolean {
  const tolerance = Math.max(4, bitmapHeight * 0.06);
  const overlaps = Math.max(previous.y, next.y)
    <= Math.min(previous.y + previous.height, next.y + next.height) + tolerance;
  if (overlaps) return true;
  const sameSlot = Math.abs(centerX(next) - centerX(previous))
    <= Math.max(2, (pitch > 0 ? pitch : previous.width * 1.6) * 0.5);
  if (sameSlot) return false;
  const gap = Math.max(next.y - (previous.y + previous.height), previous.y - (next.y + next.height));
  return gap <= bitmapHeight * 0.15;
}

function scaleRect<K>(
  observation: TrackObservation<K>,
  bitmapWidth: number,
  bitmapHeight: number,
): BitmapRect | null {
  if (!(observation.bitmapWidth > 0 && observation.bitmapHeight > 0)) return null;
  const sx = bitmapWidth / observation.bitmapWidth;
  const sy = bitmapHeight / observation.bitmapHeight;
  const { rect } = observation;
  return { x: rect.x * sx, y: rect.y * sy, width: rect.width * sx, height: rect.height * sy };
}

function sameSlot<K>(a: TrackObservation<K>, b: TrackObservation<K>): boolean {
  if (a.source !== b.source) return false;
  const scaled = scaleRect(a, b.bitmapWidth, b.bitmapHeight);
  if (!scaled) return false;
  const tolerance = Math.max(2, (b.pitch || b.rect.width * 1.5) * 0.5);
  if (Math.abs(centerX(scaled) - centerX(b.rect)) > tolerance) return false;
  // Confirmations must agree vertically too, so alternating glitches at one
  // x (a candle, then a volume bar below it) never add up to a switch.
  const verticalTolerance = Math.max(6, b.bitmapHeight * 0.08);
  return Math.abs(scaled.y + scaled.height / 2 - (b.rect.y + b.rect.height / 2))
    <= verticalTolerance + Math.max(scaled.height, b.rect.height) / 2;
}

/**
 * True when `next` is the same candle (any height change, including a collapse
 * to a doji) or the series advancing up to a few slots to the right. Rects are
 * in one coordinate space; `pitch` is the candle spacing in that space.
 */
export function isPlausibleCandleContinuation(
  previous: BitmapRect,
  next: BitmapRect,
  pitch = 0,
): boolean {
  const width = Math.max(1, Math.min(previous.width, next.width));
  const widthRatio = Math.max(previous.width, next.width) / width;
  if (widthRatio > 2.25) return false;
  const spacing = pitch > 0 ? pitch : Math.max(previous.width, next.width) * 1.6;
  const delta = centerX(next) - centerX(previous);
  const sameSlotTolerance = Math.max(2, spacing * 0.5);
  if (Math.abs(delta) <= sameSlotTolerance) return true;
  return delta > 0 && delta <= spacing * 2.5;
}

function centerX(rect: BitmapRect): number {
  return rect.x + rect.width / 2;
}

/* ------------------------------------------------------------------------ */
/* Provider                                                                 */
/* ------------------------------------------------------------------------ */

/**
 * Finds and follows the newest candlestick body drawn on any visible 2D chart
 * canvas of a document. Reads are cropped to the visible area, bounded in
 * size and paused in background tabs.
 */
export class CanvasCandleTargetProvider implements CandleTargetProvider {
  private readonly overlayHost: HTMLElement | null;
  private readonly scanIntervalMs: number;
  private readonly discoveryIntervalMs: number;
  private readonly notFoundScanIntervalMs: number;
  private readonly maxCandidateCanvases: number;
  private readonly maxReadPixels: number;
  private readonly detectorOptions: ProviderDetectorOptions;
  private readonly targetDocument: Document | null;
  private readonly targetWindow: (Window & typeof globalThis) | null;
  private readonly usesBinanceCanvasLayers: boolean;
  private readonly listeners = new Set<AutomaticCandleTargetListener>();
  private readonly stabilizer = new CandleTrackStabilizer<HTMLCanvasElement>();
  private readonly temporarilyUnreadable = new WeakMap<HTMLCanvasElement, number>();

  private snapshot: AutomaticCandleTargetSnapshot = INITIAL_SNAPSHOT;
  private candidates: CanvasCandidate[] = [];
  private activeDirection: CandleDirection = "unknown";
  private activeConfidence = 0;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchNeedsReset = true;
  private mutationObserver: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private observedCanvas: HTMLCanvasElement | null = null;
  private scanTimer: number | null = null;
  private scanDueAt = Number.POSITIVE_INFINITY;
  private projectionFrame = 0;
  private running = false;
  private scanInProgress = false;
  private candidatesDirty = true;
  private lastDiscoveryAt = Number.NEGATIVE_INFINITY;

  constructor(options: CanvasCandleTargetProviderOptions = {}) {
    this.targetDocument = options.document
      ?? (typeof document === "undefined" ? null : document);
    this.targetWindow = this.targetDocument?.defaultView
      ?? (typeof window === "undefined" ? null : window);
    this.usesBinanceCanvasLayers = hasSiteHostname(
      this.targetDocument?.location?.href,
      this.targetDocument?.referrer,
      "binance.com",
    );
    this.overlayHost = options.overlayHost ?? null;
    this.scanIntervalMs = positiveNumber(options.scanIntervalMs, DEFAULT_SCAN_INTERVAL_MS, 50);
    this.discoveryIntervalMs = positiveNumber(
      options.discoveryIntervalMs,
      DEFAULT_DISCOVERY_INTERVAL_MS,
      250,
    );
    this.notFoundScanIntervalMs = positiveNumber(
      options.notFoundScanIntervalMs,
      DEFAULT_NOT_FOUND_INTERVAL_MS,
      100,
    );
    this.maxCandidateCanvases = Math.max(
      1,
      Math.floor(positiveNumber(options.maxCandidateCanvases, DEFAULT_MAX_CANDIDATES, 1)),
    );
    this.maxReadPixels = Math.max(
      100_000,
      Math.floor(positiveNumber(options.maxReadPixels, DEFAULT_MAX_READ_PIXELS, 100_000)),
    );
    this.detectorOptions = resolveCanvasCandleDetectorOptionsForPage(
      this.targetDocument?.location?.href,
      this.targetDocument?.referrer,
      options.detectorOptions,
    );

    if (!this.hasRequiredCanvasApis()) {
      this.snapshot = { ...INITIAL_SNAPSHOT, status: "unsupported", adapterName: null };
    }
  }

  getTarget(): CandleTarget | null {
    const target = this.snapshot.target;
    return target
      ? { coordinateSpace: "page", center: { ...target.center }, height: target.height }
      : null;
  }

  getSnapshot = (): AutomaticCandleTargetSnapshot => this.snapshot;

  subscribe = (listener: AutomaticCandleTargetListener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    if (this.running || this.snapshot.status === "unsupported") return;
    this.running = true;
    this.installObservers();
    if (!this.targetDocument?.hidden) {
      if (!this.snapshot.target) this.publish({ ...INITIAL_SNAPSHOT });
      this.queueScan(0, true);
    }
  }

  stop(): void {
    if (this.snapshot.status === "unsupported") return;
    this.running = false;
    this.cancelScheduledWork();
    this.removeObservers();
    this.clearTransientDetection();
    this.publish(PAUSED_SNAPSHOT);
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  /* ----------------------------- lifecycle ------------------------------ */

  private clearTransientDetection(): void {
    this.stabilizer.reset();
    this.observeActiveCanvas(null);
    this.candidates = [];
    this.candidatesDirty = true;
    this.lastDiscoveryAt = Number.NEGATIVE_INFINITY;
    this.activeConfidence = 0;
    this.activeDirection = "unknown";
    if (this.scratchCanvas) {
      this.scratchCanvas.width = 0;
      this.scratchCanvas.height = 0;
    }
    this.scratchCanvas = null;
    this.scratchNeedsReset = true;
  }

  private hasRequiredCanvasApis(): boolean {
    if (!this.targetDocument || !this.targetWindow) return false;
    try {
      const probe = this.targetDocument.createElement("canvas");
      return typeof probe.getContext === "function"
        && typeof this.targetWindow.MutationObserver === "function";
    } catch {
      return false;
    }
  }

  private installObservers(): void {
    const targetDocument = this.targetDocument;
    const targetWindow = this.targetWindow;
    if (!targetDocument || !targetWindow) return;

    this.mutationObserver = new targetWindow.MutationObserver((records) => {
      if (!records.some(mutationTouchesCanvas)) return;
      this.candidatesDirty = true;
      this.queueScan(100, true);
    });
    const root = targetDocument.documentElement ?? targetDocument.body;
    if (root) this.mutationObserver.observe(root, { childList: true, subtree: true });

    if (typeof targetWindow.ResizeObserver === "function") {
      this.resizeObserver = new targetWindow.ResizeObserver(() => {
        this.candidatesDirty = true;
        this.queueScan(30, true);
      });
      if (this.observedCanvas) this.resizeObserver.observe(this.observedCanvas);
    }

    targetDocument.addEventListener("visibilitychange", this.handleVisibilityChange);
    targetWindow.addEventListener("resize", this.handleResize, { passive: true });
    targetWindow.addEventListener("scroll", this.handleScroll, { capture: true, passive: true });
    targetWindow.visualViewport?.addEventListener("resize", this.handleResize, { passive: true });
    targetWindow.visualViewport?.addEventListener("scroll", this.handleScroll, { passive: true });
    // Panning or zooming a chart redraws it immediately; rescan right away
    // instead of waiting for the next poll so the pet follows the gesture.
    targetWindow.addEventListener("wheel", this.handleChartGesture, { capture: true, passive: true });
    targetWindow.addEventListener("pointerup", this.handleChartGesture, { capture: true, passive: true });
  }

  private removeObservers(): void {
    const targetDocument = this.targetDocument;
    const targetWindow = this.targetWindow;
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (!targetDocument || !targetWindow) return;
    targetDocument.removeEventListener("visibilitychange", this.handleVisibilityChange);
    targetWindow.removeEventListener("resize", this.handleResize);
    targetWindow.removeEventListener("scroll", this.handleScroll, true);
    targetWindow.visualViewport?.removeEventListener("resize", this.handleResize);
    targetWindow.visualViewport?.removeEventListener("scroll", this.handleScroll);
    targetWindow.removeEventListener("wheel", this.handleChartGesture, true);
    targetWindow.removeEventListener("pointerup", this.handleChartGesture, true);
  }

  private cancelScheduledWork(): void {
    const targetWindow = this.targetWindow;
    if (!targetWindow) return;
    if (this.scanTimer !== null) {
      targetWindow.clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.projectionFrame !== 0) {
      targetWindow.cancelAnimationFrame(this.projectionFrame);
      this.projectionFrame = 0;
    }
    this.scanDueAt = Number.POSITIVE_INFINITY;
  }

  private readonly handleVisibilityChange = (): void => {
    // A hidden tab can skip many candle updates. Drop coordinate trust and
    // rediscover from scratch when the tab becomes visible again.
    this.stabilizer.reset();
    this.observeActiveCanvas(null);
    this.candidatesDirty = true;
    if (this.targetDocument?.hidden) {
      this.cancelScheduledWork();
      return;
    }
    this.publish({ ...INITIAL_SNAPSHOT });
    this.queueScan(0, true);
  };

  private readonly handleResize = (): void => {
    this.candidatesDirty = true;
    this.queueScan(30, true);
  };

  private readonly handleChartGesture = (): void => {
    this.queueScan(60, false);
  };

  private readonly handleScroll = (): void => {
    const targetWindow = this.targetWindow;
    if (!this.running || !targetWindow || this.projectionFrame !== 0) return;
    this.projectionFrame = targetWindow.requestAnimationFrame(() => {
      this.projectionFrame = 0;
      if (!this.projectTracked()) this.queueScan(0, false);
    });
  };

  private queueScan(delayMs: number, rediscover: boolean): void {
    const targetWindow = this.targetWindow;
    if (rediscover) this.candidatesDirty = true;
    if (!this.running || !targetWindow || this.targetDocument?.hidden || this.scanInProgress) return;
    const delay = Math.max(0, delayMs);
    const dueAt = targetWindow.performance.now() + delay;
    if (this.scanTimer !== null && dueAt >= this.scanDueAt - 1) return;
    if (this.scanTimer !== null) targetWindow.clearTimeout(this.scanTimer);
    this.scanDueAt = dueAt;
    this.scanTimer = targetWindow.setTimeout(() => {
      this.scanTimer = null;
      this.scanDueAt = Number.POSITIVE_INFINITY;
      this.runScan();
    }, delay);
  }

  /* -------------------------------- scan -------------------------------- */

  private runScan(): void {
    const targetWindow = this.targetWindow;
    if (!this.running || !targetWindow || this.targetDocument?.hidden || this.scanInProgress) return;
    this.scanInProgress = true;
    try {
      const now = targetWindow.performance.now();
      const tracked = this.stabilizer.tracked?.source ?? null;
      const shouldDiscover = this.candidatesDirty
        || (tracked !== null && !tracked.isConnected)
        || now - this.lastDiscoveryAt >= this.discoveryIntervalMs;
      if (shouldDiscover) this.discoverCandidates(now);

      const reading = this.findBestReading(shouldDiscover || tracked === null);
      const decision = this.stabilizer.observe(reading && {
        source: reading.canvas,
        bitmapWidth: reading.bitmapWidth,
        bitmapHeight: reading.bitmapHeight,
        rect: reading.rect,
        pitch: reading.pitch,
        confidence: reading.confidence,
      });
      if (decision === "accept" && reading) {
        this.activeConfidence = reading.confidence;
        this.activeDirection = reading.direction;
        this.observeActiveCanvas(reading.canvas);
      }
      if (decision === "drop") this.observeActiveCanvas(null);
      if (!this.projectTracked()) {
        this.publish(this.stabilizer.tracked ? { ...INITIAL_SNAPSHOT } : NOT_FOUND_SNAPSHOT);
      }
    } finally {
      this.scanInProgress = false;
      this.queueScan(
        this.snapshot.status === "tracking" ? this.scanIntervalMs : this.notFoundScanIntervalMs,
        false,
      );
    }
  }

  private discoverCandidates(now: number): void {
    const targetDocument = this.targetDocument;
    if (!targetDocument) return;
    const allCanvases = collectOpenShadowCanvases(targetDocument)
      .filter((canvas) => canvas.isConnected && !this.isExtensionCanvas(canvas));
    const scoredCandidates: CanvasCandidate[] = [];
    for (const canvas of allCanvases) {
      const scored = this.scoreCanvas(canvas);
      if (scored) scoredCandidates.push(scored);
    }
    scoredCandidates.sort((a, b) => Number(b.isPriceLayer) - Number(a.isPriceLayer) || b.score - a.score);
    // One candidate per layer stack; the best-ranked layer represents it.
    const candidates: CanvasCandidate[] = [];
    const claimed = new Set<HTMLCanvasElement>();
    for (const candidate of scoredCandidates) {
      if (claimed.has(candidate.canvas)) continue;
      candidate.layers = allCanvases.filter((canvas) => (
        canvas === candidate.canvas || (isSameLayerStack(canvas, candidate.canvas) && this.isPainted(canvas))
      ));
      for (const layer of candidate.layers) claimed.add(layer);
      candidates.push(candidate);
    }
    // A structurally proven price layer (Binance `scene`, a TradingView price
    // pane) is the chart. Side panels such as an order book must never
    // compete with it.
    const priceLayers = candidates.filter((candidate) => candidate.isPriceLayer);
    this.candidates = (priceLayers.length > 0 ? priceLayers : candidates)
      .slice(0, this.maxCandidateCanvases);
    this.candidatesDirty = false;
    this.lastDiscoveryAt = now;
  }

  private scoreCanvas(canvas: HTMLCanvasElement): CanvasCandidate | null {
    const targetWindow = this.targetWindow;
    if (!targetWindow || !canvas.isConnected || this.isExtensionCanvas(canvas)) return null;
    if (canvas.width <= 0 || canvas.height <= 0) return null;

    const { layerKind, ownRole, role, isPriceLayer } = classifyCanvasElement(
      canvas,
      this.usesBinanceCanvasLayers,
    );
    if (layerKind === "non-data" || ownRole.nonDataLayerHint) return null;

    const rect = canvas.getBoundingClientRect();
    const viewportWidth = Math.max(1, targetWindow.innerWidth);
    const viewportHeight = Math.max(1, targetWindow.innerHeight);
    const visibleWidth = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0));
    const visibleHeight = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0));
    if (visibleWidth < MIN_VISIBLE_WIDTH || !isCanvasHeightEligibleForLayer(visibleHeight, layerKind)) {
      return null;
    }

    const style = targetWindow.getComputedStyle(canvas);
    if (
      style.display === "none"
      || style.visibility === "hidden"
      || Number.parseFloat(style.opacity || "1") <= 0.01
    ) return null;

    // Explicit indicator panes (volume, RSI, MACD...) never carry price candles.
    if (role.indicatorHint && !role.priceSeriesHint) return null;
    const areaRatio = Math.min(1, (visibleWidth * visibleHeight) / (viewportWidth * viewportHeight));
    const aspect = rect.width / Math.max(1, rect.height);
    // Candlestick charts run along a horizontal time axis and are wider than
    // tall. Tall panels (order books, trade lists, depth ladders) draw rows
    // of colored digits that can mimic a short candle series.
    if (!isPriceLayer && visibleWidth < visibleHeight * MIN_CHART_ASPECT) return null;
    const hints = canvasHintText(canvas);
    return {
      canvas,
      isPriceLayer,
      areaRatio,
      layers: [canvas],
      score: areaRatio * 5
        + (aspect >= 1.25 ? 1 : Math.max(0, aspect - 0.5))
        + (/chart|candle|trading|series|plot|pane|kline|tv-/.test(hints) ? 1 : 0)
        + (role.priceSeriesHint || isPriceLayer ? 2 : 0)
        - (role.indicatorHint ? 3 : 0)
        - (/captcha|signature|game|map|video|particle/.test(hints) ? 4 : 0),
    };
  }

  private isExtensionCanvas(canvas: HTMLCanvasElement): boolean {
    if (this.overlayHost) {
      if (this.overlayHost === canvas || this.overlayHost.contains(canvas)) return true;
      if (canvas.getRootNode() === this.overlayHost.shadowRoot) return true;
    }
    if (canvas.closest("[data-chartling-extension]")) return true;
    const root = canvas.getRootNode();
    return typeof ShadowRoot !== "undefined"
      && root instanceof ShadowRoot
      && root.host.hasAttribute("data-chartling-extension");
  }

  private isPainted(canvas: HTMLCanvasElement): boolean {
    if (canvas.width <= 0 || canvas.height <= 0) return false;
    const style = this.targetWindow?.getComputedStyle(canvas);
    return !style
      || (style.display !== "none"
        && style.visibility !== "hidden"
        && Number.parseFloat(style.opacity || "1") > 0.01);
  }

  /**
   * Reads the tracked canvas every scan. All candidates are compared only on
   * discovery scans or while nothing is tracked, which keeps the steady-state
   * cost to a single canvas read.
   */
  private findBestReading(compareAll: boolean): CanvasReading | null {
    const trackedCanvas = this.stabilizer.tracked?.source ?? null;
    const trackedCandidate = trackedCanvas
      ? this.candidates.find((candidate) => candidate.canvas === trackedCanvas) ?? null
      : null;
    let best: CanvasReading | null = trackedCandidate ? this.readCanvas(trackedCandidate) : null;
    if (!compareAll && best) return best;
    for (const candidate of this.candidates) {
      if (candidate === trackedCandidate) continue;
      const reading = this.readCanvas(candidate);
      if (!reading) continue;
      const bestRank = best
        ? best.rank + (best.canvas === trackedCanvas ? ACTIVE_CANVAS_RANK_BONUS : 0)
        : Number.NEGATIVE_INFINITY;
      if (reading.rank > bestRank) best = reading;
    }
    return best;
  }

  private readCanvas(candidate: CanvasCandidate): CanvasReading | null {
    const { canvas } = candidate;
    const targetWindow = this.targetWindow;
    if (!targetWindow) return null;
    const now = targetWindow.performance.now();
    if ((this.temporarilyUnreadable.get(canvas) ?? 0) > now) return null;
    try {
      const clientRect = canvas.getBoundingClientRect();
      if (clientRect.width <= 0 || clientRect.height <= 0) return null;
      const crop = calculateReadCrop(
        canvas.width,
        canvas.height,
        clientRect,
        targetWindow.innerWidth,
        targetWindow.innerHeight,
      );
      if (!crop) return null;
      const sample = this.readCroppedBitmap(candidate, crop, clientRect);
      if (!sample) return null;

      const tracked = this.stabilizer.tracked;
      const trackedBodyRect = tracked && tracked.source === canvas
        && tracked.bitmapWidth === canvas.width && tracked.bitmapHeight === canvas.height
        ? projectSourceBitmapRectToSample(tracked.rect, crop, sample.imageData.width, sample.imageData.height)
        : undefined;
      const detection = detectLatestCandleBody(sample.imageData, {
        ...this.detectorOptions,
        devicePixelRatio: sample.effectiveDpr,
        trackedBodyRect,
        trustedPriceCanvas: candidate.isPriceLayer,
      });
      if (!detection) return null;
      const rank = rankDetection(detection, candidate);
      if (rank < MIN_RANK) return null;
      const xScale = crop.width / sample.imageData.width;
      const rect = restoreSampledBitmapRect(
        detection.bodyRect,
        crop,
        sample.imageData.width,
        sample.imageData.height,
      );
      // Pixels of a chart hidden behind another panel can still be read.
      // Only a candle the user can actually see at that point counts.
      const viewportX = clientRect.left + ((rect.x + rect.width / 2) / canvas.width) * clientRect.width;
      const viewportY = clientRect.top + ((rect.y + rect.height / 2) / canvas.height) * clientRect.height;
      if (this.targetDocument && !isCanvasVisibleAt(this.targetDocument, canvas, viewportX, viewportY)) {
        return null;
      }
      return {
        canvas,
        bitmapWidth: canvas.width,
        bitmapHeight: canvas.height,
        rect,
        pitch: detection.pitch * xScale,
        confidence: detection.confidence,
        direction: detection.direction,
        rank,
      };
    } catch (error) {
      // SecurityError (tainted canvas), detached or resized canvases and
      // unusual context implementations are normal on arbitrary pages.
      this.scratchNeedsReset = true;
      if (isSecurityError(error)) this.temporarilyUnreadable.set(canvas, now + 30_000);
      return null;
    }
  }

  private readCroppedBitmap(
    candidate: CanvasCandidate,
    crop: BitmapRect,
    clientRect: DOMRect,
  ): { imageData: ImageData; effectiveDpr: number } | null {
    try {
      return this.readLayers(candidate.layers, candidate.canvas, crop, clientRect);
    } catch (error) {
      // One cross-origin layer taints the composite; fall back to the base.
      if (!isSecurityError(error) || candidate.layers.length <= 1) throw error;
      this.scratchNeedsReset = true;
      candidate.layers = [candidate.canvas];
      return this.readLayers(candidate.layers, candidate.canvas, crop, clientRect);
    }
  }

  private readLayers(
    layers: readonly HTMLCanvasElement[],
    source: HTMLCanvasElement,
    crop: BitmapRect,
    clientRect: DOMRect,
  ): { imageData: ImageData; effectiveDpr: number } | null {
    const targetDocument = this.targetDocument;
    if (!targetDocument) return null;
    const nativeDpr = source.width / clientRect.width;
    const scale = chooseSampleScale(crop.width, crop.height, nativeDpr, this.maxReadPixels);
    const sampleWidth = Math.max(1, Math.round(crop.width * scale));
    const sampleHeight = Math.max(1, Math.round(crop.height * scale));
    const scratch = this.scratchCanvas ?? targetDocument.createElement("canvas");
    this.scratchCanvas = scratch;
    // Assigning dimensions resets both the bitmap and its origin-clean flag,
    // which matters after a previous candidate tainted the scratch canvas.
    if (this.scratchNeedsReset || scratch.width !== sampleWidth || scratch.height !== sampleHeight) {
      scratch.width = sampleWidth;
      scratch.height = sampleHeight;
      this.scratchNeedsReset = false;
    }
    const context = scratch.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, sampleWidth, sampleHeight);
    for (const layer of layers) {
      // Layers may use different backing resolutions; map the crop into each.
      const sx = layer.width / source.width;
      const sy = layer.height / source.height;
      context.drawImage(
        layer,
        crop.x * sx,
        crop.y * sy,
        crop.width * sx,
        crop.height * sy,
        0,
        0,
        sampleWidth,
        sampleHeight,
      );
    }
    return {
      imageData: context.getImageData(0, 0, sampleWidth, sampleHeight),
      effectiveDpr: Math.max(0.25, nativeDpr * (sampleWidth / crop.width)),
    };
  }

  /* ----------------------------- publishing ----------------------------- */

  private observeActiveCanvas(canvas: HTMLCanvasElement | null): void {
    if (canvas === this.observedCanvas) return;
    this.resizeObserver?.disconnect();
    this.observedCanvas = canvas;
    if (canvas) this.resizeObserver?.observe(canvas);
  }

  /** Publishes the tracked candle at its current page position. */
  private projectTracked(): boolean {
    const tracked = this.stabilizer.tracked;
    const targetWindow = this.targetWindow;
    if (!tracked || !targetWindow) return false;
    const canvas = tracked.source;
    if (
      !canvas.isConnected
      || canvas.width !== tracked.bitmapWidth
      || canvas.height !== tracked.bitmapHeight
    ) return false;
    const clientRect = canvas.getBoundingClientRect();
    if (clientRect.width <= 0 || clientRect.height <= 0) return false;
    const projected = projectBitmapBodyRectToPage(
      tracked.rect,
      canvas.width,
      canvas.height,
      clientRect,
      targetWindow.scrollX,
      targetWindow.scrollY,
    );
    this.publish({
      status: "tracking",
      target: projected.target,
      confidence: clamp(this.activeConfidence, 0, 1),
      adapterName: ADAPTER_NAME,
      bodyRect: projected.bodyRect,
      surfaceRect: projected.surfaceRect,
      direction: this.activeDirection,
    });
    return true;
  }

  private publish(next: AutomaticCandleTargetSnapshot): void {
    if (sameSnapshot(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener(next);
  }
}

/* ------------------------------------------------------------------------ */
/* Geometry helpers                                                         */
/* ------------------------------------------------------------------------ */

/** Combines detector evidence with the canvas' structural role. */
export function rankDetection(
  detection: Pick<CanvasCandleDetection, "confidence" | "priceSeriesConfidence"> & {
    readonly seriesSpan?: number;
  },
  candidate: { readonly score: number; readonly isPriceLayer: boolean; readonly areaRatio?: number },
): number {
  return clamp(detection.confidence, 0, 1) * 0.6
    + clamp(detection.priceSeriesConfidence, 0, 1) * 0.4
    + (candidate.isPriceLayer ? 0.1 : 0)
    // The main chart is usually the largest canvas and its series spans the
    // plot; side panels (order books, mini charts) are smaller and shorter.
    + clamp((candidate.areaRatio ?? 0) / 0.25, 0, 1) * 0.5
    + clamp((detection.seriesSpan ?? 0) / 0.5, 0, 1) * 0.15
    + clamp(candidate.score, -5, 10) * 0.01;
}

/** Finds canvases in the page and in open Shadow DOM roots. */
export function collectOpenShadowCanvases(targetDocument: Document): HTMLCanvasElement[] {
  const canvases = new Set<HTMLCanvasElement>();
  const roots: Array<Document | ShadowRoot> = [targetDocument];
  const seen = new Set<Document | ShadowRoot>();
  while (roots.length > 0) {
    const root = roots.pop()!;
    if (seen.has(root)) continue;
    seen.add(root);
    for (const canvas of root.querySelectorAll("canvas")) canvases.add(canvas);
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
    }
  }
  return [...canvases];
}

/**
 * The visible part of a canvas in bitmap pixels, starting no further left than
 * a quarter of its width. The left context keeps enough history to establish
 * the candle cadence while bounding the read.
 */
export function calculateReadCrop(
  width: number,
  height: number,
  clientRect: Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height"> & Partial<DOMRect>,
  viewportWidth: number,
  viewportHeight: number,
): BitmapRect | null {
  const visibleLeft = Math.max(clientRect.left, 0);
  const visibleTop = Math.max(clientRect.top, 0);
  const visibleRight = Math.min(clientRect.right, viewportWidth);
  const visibleBottom = Math.min(clientRect.bottom, viewportHeight);
  if (visibleRight <= visibleLeft || visibleBottom <= visibleTop) return null;
  const toBitmapX = (x: number) => ((x - clientRect.left) / clientRect.width) * width;
  const toBitmapY = (y: number) => ((y - clientRect.top) / clientRect.height) * height;
  const x = Math.max(Math.floor(width * HORIZONTAL_CONTEXT_START_RATIO), Math.floor(toBitmapX(visibleLeft)));
  const y = Math.max(0, Math.floor(toBitmapY(visibleTop)));
  const right = Math.min(width, Math.ceil(toBitmapX(visibleRight)));
  const bottom = Math.min(height, Math.ceil(toBitmapY(visibleBottom)));
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Downsampling factor for a crop. One sample pixel per CSS pixel is the floor,
 * so one-CSS-pixel wicks always survive nearest-neighbor sampling.
 */
export function chooseSampleScale(
  width: number,
  height: number,
  nativeDpr: number,
  maxPixels: number,
): number {
  const budgetScale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, width * height)));
  const thinWickFloor = Math.min(1, 1 / Math.max(0.01, nativeDpr));
  return Math.max(budgetScale, thinWickFloor);
}

/** Projects a source-bitmap body into the current cropped/downsampled sample. */
export function projectSourceBitmapRectToSample(
  sourceBodyRect: BitmapRect,
  crop: BitmapRect,
  sampleWidth: number,
  sampleHeight: number,
): BitmapRect {
  const xScale = sampleWidth / crop.width;
  const yScale = sampleHeight / crop.height;
  return {
    x: (sourceBodyRect.x - crop.x) * xScale,
    y: (sourceBodyRect.y - crop.y) * yScale,
    width: sourceBodyRect.width * xScale,
    height: sourceBodyRect.height * yScale,
  };
}

/** Restores a detector result from a cropped/downsampled read to source pixels. */
export function restoreSampledBitmapRect(
  sampleBodyRect: BitmapRect,
  crop: BitmapRect,
  sampleWidth: number,
  sampleHeight: number,
): BitmapRect {
  const xScale = crop.width / sampleWidth;
  const yScale = crop.height / sampleHeight;
  return {
    x: crop.x + sampleBodyRect.x * xScale,
    y: crop.y + sampleBodyRect.y * yScale,
    width: sampleBodyRect.width * xScale,
    height: sampleBodyRect.height * yScale,
  };
}

/** Converts a source-bitmap candle body to page-space CSS pixels. */
export function projectBitmapBodyRectToPage(
  bitmapRect: BitmapRect,
  bitmapWidth: number,
  bitmapHeight: number,
  clientRect: Pick<DOMRect, "left" | "top" | "width" | "height"> & Partial<DOMRect>,
  scrollX: number,
  scrollY: number,
): ProjectedDetection {
  const xScale = clientRect.width / bitmapWidth;
  const yScale = clientRect.height / bitmapHeight;
  const bodyRect: PageSpaceCandleBodyRect = {
    x: clientRect.left + scrollX + bitmapRect.x * xScale,
    y: clientRect.top + scrollY + bitmapRect.y * yScale,
    width: bitmapRect.width * xScale,
    height: bitmapRect.height * yScale,
  };
  const surfaceRect: PageSpaceCandleBodyRect = {
    x: clientRect.left + scrollX,
    y: clientRect.top + scrollY,
    width: Math.max(Number.EPSILON, clientRect.width),
    height: Math.max(Number.EPSILON, clientRect.height),
  };
  return { bodyRect, surfaceRect, target: createCandleTargetFromBodyRect(bodyRect) };
}

/** Makes the filled body authoritative for the target center and edge anchors. */
export function createCandleTargetFromBodyRect(bodyRect: PageSpaceCandleBodyRect): CandleTarget {
  return {
    coordinateSpace: "page",
    center: { x: bodyRect.x + bodyRect.width / 2, y: bodyRect.y + bodyRect.height / 2 },
    height: Math.max(Number.EPSILON, bodyRect.height),
  };
}

/* ------------------------------------------------------------------------ */
/* Detector options                                                         */
/* ------------------------------------------------------------------------ */

/**
 * Detector options for a page. The detector is generic: it infers in-bitmap
 * price axes, volume panes and overlays from pixels alone, so no site needs
 * hard-coded tuning. Caller overrides are passed through unchanged.
 */
export function resolveCanvasCandleDetectorOptionsForPage(
  _locationHref: string | null | undefined,
  _referrer: string | null | undefined,
  overrides: ProviderDetectorOptions = {},
): ProviderDetectorOptions {
  return { ...overrides };
}

/**
 * Options for a structurally proven price layer whose axis is drawn on a
 * separate element. `rightGutterCssPx` reserves plot-local annotations.
 */
export function resolveCanvasDetectorOptionsForLayer(
  options: ProviderDetectorOptions,
  usesSeparatePriceAxis: boolean,
  rightGutterCssPx = 0,
): ProviderDetectorOptions {
  return usesSeparatePriceAxis
    ? { ...options, rightAxisGutterCssPx: Math.max(0, rightGutterCssPx), rightAxisGutterRatio: 0 }
    : options;
}

/* ------------------------------------------------------------------------ */
/* Canvas role classification                                               */
/* ------------------------------------------------------------------------ */

function mutationTouchesCanvas(record: MutationRecord): boolean {
  const nodes = [...record.addedNodes, ...record.removedNodes];
  return nodes.some((node) => {
    if (typeof Element === "undefined" || !(node instanceof Element)) return false;
    return node.tagName === "CANVAS" || Boolean(node.querySelector("canvas"));
  });
}

function canvasHintText(canvas: HTMLCanvasElement): string {
  const chunks: string[] = [];
  let element: Element | null = canvas;
  for (let depth = 0; element && depth < 4; depth += 1) {
    chunks.push(
      element.id,
      typeof element.className === "string" ? element.className : "",
      element.getAttribute("aria-label") || "",
      element.getAttribute("data-name") || "",
      element.getAttribute("role") || "",
    );
    element = element.parentElement;
  }
  return normalizeCanvasHintText(chunks.join(" "));
}

function canvasOwnHintText(canvas: HTMLCanvasElement): string {
  return normalizeCanvasHintText([
    canvas.id,
    typeof canvas.className === "string" ? canvas.className : "",
    canvas.getAttribute("aria-label") || "",
    canvas.getAttribute("data-name") || "",
    canvas.getAttribute("role") || "",
  ].join(" "));
}

function hasChartLabeledPaneTopSibling(canvas: HTMLCanvasElement): boolean {
  const parent = canvas.parentElement;
  if (!parent) return false;
  return Array.from(parent.children).some((sibling) =>
    sibling !== canvas
    && sibling.tagName === "CANVAS"
    && (sibling as HTMLCanvasElement).width === canvas.width
    && (sibling as HTMLCanvasElement).height === canvas.height
    && isTradingViewChartAccessibilityLabel(sibling.getAttribute("aria-label")));
}

function hasSameSizeCanvasSibling(canvas: HTMLCanvasElement): boolean {
  const parent = canvas.parentElement;
  if (!parent) return false;
  return Array.from(parent.children).some((sibling) =>
    sibling !== canvas
    && sibling.tagName === "CANVAS"
    && (sibling as HTMLCanvasElement).width === canvas.width
    && (sibling as HTMLCanvasElement).height === canvas.height);
}

/**
 * True when two canvases are layers of one chart: the same on-screen box,
 * inside a shared ancestor no more than two levels up.
 */
export function isSameLayerStack(a: HTMLCanvasElement, b: HTMLCanvasElement): boolean {
  if (a === b) return true;
  const ra = a.getBoundingClientRect();
  const rb = b.getBoundingClientRect();
  if (
    Math.abs(ra.left - rb.left) > 1
    || Math.abs(ra.top - rb.top) > 1
    || Math.abs(ra.width - rb.width) > 1
    || Math.abs(ra.height - rb.height) > 1
  ) return false;
  let ancestor: Element | null = a.parentElement;
  for (let depth = 0; ancestor && depth < 2; depth += 1) {
    if (ancestor.contains(b)) return true;
    ancestor = ancestor.parentElement;
  }
  return false;
}

export interface CanvasElementClassification {
  readonly layerKind: BinanceCanvasLayerKind;
  readonly ownRole: CanvasRoleEvidence;
  readonly role: CanvasRoleEvidence;
  readonly isPriceLayer: boolean;
}

/** Structural role of a canvas element, shared by discovery and diagnostics. */
export function classifyCanvasElement(
  canvas: HTMLCanvasElement,
  usesBinanceCanvasLayers: boolean,
): CanvasElementClassification {
  const ownHints = canvasOwnHintText(canvas);
  const layerKind = classifyBinanceCanvasLayer(
    canvas.getAttribute("data-name"),
    usesBinanceCanvasLayers ? ownHints : "",
    hasChartLabeledPaneTopSibling(canvas),
    isTradingViewChartAccessibilityLabel(canvas.getAttribute("aria-label")),
    hasSameSizeCanvasSibling(canvas),
  );
  return {
    layerKind,
    ownRole: classifyCanvasRoleHintText(ownHints),
    role: classifyCanvasRoleHintText(canvasHintText(canvas)),
    isPriceLayer: layerKind === "tradingview-price-pane"
      || (usesBinanceCanvasLayers && layerKind === "original-price-scene"),
  };
}

/** True when a document (or the page embedding its frame) is Binance. */
export function usesBinanceCanvasLayersForDocument(targetDocument: Document): boolean {
  return hasSiteHostname(targetDocument.location?.href, targetDocument.referrer, "binance.com");
}

/** TradingView localizes the chart overlay's accessibility label. */
export function isTradingViewChartAccessibilityLabel(label: string | null | undefined): boolean {
  const normalized = (label ?? "").trim().toLowerCase();
  if (!normalized) return false;
  return /\bchart\b|차트|チャート|图表|圖表|gr[aá]fico|grafik|graphique|grafico|grafiek/u.test(normalized);
}

/** Classifies semantic canvas/ancestor hints without assuming pane position. */
export function classifyCanvasRoleHintText(hintText: string): CanvasRoleEvidence {
  const normalized = normalizeCanvasHintText(hintText);
  const tokens = new Set(normalized.split(/[^a-z0-9]+/).filter(Boolean));
  const has = (...values: readonly string[]) => values.some((value) => tokens.has(value));
  return {
    priceSeriesHint: has("price", "candle", "candles", "candlestick", "candlesticks", "ohlc", "kline")
      || /(?:^|\s)k\s*line(?:\s|$)/.test(normalized),
    indicatorHint: has(
      "indicator", "indicators", "volume", "histogram", "oscillator", "rsi", "macd",
      "stoch", "stochastic", "cci", "atr", "adx", "obv",
    ),
    nonDataLayerHint: has(
      "frame", "grid", "axis", "axes", "hit", "info", "mark", "crosshair",
      "annotation", "overlay", "background",
    ),
  };
}

/**
 * Separates price-bearing layers from chrome in layered chart stacks:
 * TradingView's `pane-canvas` base (proven by its chart-labelled overlay
 * sibling) and Binance Original's `scene` layer.
 */
export function classifyBinanceCanvasLayer(
  dataName: string | null | undefined,
  ownHintText: string,
  hasChartLabeledTopSibling: boolean,
  isChartLabeledOverlay = false,
  hasSameSizeSibling = false,
): BinanceCanvasLayerKind {
  const normalizedDataName = (dataName ?? "").trim().toLowerCase();
  if (normalizedDataName === "pane-top-canvas" || (isChartLabeledOverlay && hasSameSizeSibling)) {
    return "non-data";
  }
  if (normalizedDataName === "pane-canvas") {
    return hasChartLabeledTopSibling ? "tradingview-price-pane" : "non-data";
  }
  if (!normalizedDataName && hasChartLabeledTopSibling) return "tradingview-price-pane";
  const tokens = new Set(normalizeCanvasHintText(ownHintText).split(/[^a-z0-9]+/).filter(Boolean));
  if (["frame", "mark", "info", "hit"].some((token) => tokens.has(token))) return "non-data";
  if (tokens.has("scene") && !classifyCanvasRoleHintText(ownHintText).indicatorHint) {
    return "original-price-scene";
  }
  return "other";
}

/** Admits compact price panes (Toss: 45px) without admitting short indicators. */
export function isCanvasHeightEligibleForLayer(
  height: number,
  layerKind: BinanceCanvasLayerKind,
): boolean {
  return height >= (layerKind === "tradingview-price-pane"
    ? MIN_COMPACT_PRICE_PANE_HEIGHT
    : MIN_VISIBLE_HEIGHT);
}

function normalizeCanvasHintText(hintText: string): string {
  return hintText.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
}

/* ------------------------------------------------------------------------ */
/* Small utilities                                                          */
/* ------------------------------------------------------------------------ */

function sameSnapshot(left: AutomaticCandleTargetSnapshot, right: AutomaticCandleTargetSnapshot): boolean {
  if (
    left.status !== right.status
    || left.adapterName !== right.adapterName
    || left.direction !== right.direction
    || Math.abs(left.confidence - right.confidence) > 0.001
  ) return false;
  if (!left.target || !right.target) {
    return left.target === right.target && sameOptionalRect(left.surfaceRect, right.surfaceRect);
  }
  return sameTarget(left.target, right.target)
    && sameOptionalRect(left.bodyRect, right.bodyRect)
    && sameOptionalRect(left.surfaceRect, right.surfaceRect);
}

function sameOptionalRect(
  left: PageSpaceCandleBodyRect | null | undefined,
  right: PageSpaceCandleBodyRect | null | undefined,
): boolean {
  if (!left || !right) return !left && !right;
  return near(left.x, right.x) && near(left.y, right.y)
    && near(left.width, right.width) && near(left.height, right.height);
}

function sameTarget(left: CandleTarget, right: CandleTarget): boolean {
  return near(left.center.x, right.center.x)
    && near(left.center.y, right.center.y)
    && near(left.height, right.height);
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= TARGET_EPSILON_CSS_PX;
}

function hasSiteHostname(
  locationHref: string | null | undefined,
  referrer: string | null | undefined,
  siteHostname: string,
): boolean {
  return hasHostname(locationHref, siteHostname) || hasHostname(referrer, siteHostname);
}

function hasHostname(value: string | null | undefined, siteHostname: string): boolean {
  if (!value) return false;
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === siteHostname || hostname.endsWith(`.${siteHostname}`);
  } catch {
    return false;
  }
}

function positiveNumber(value: number | undefined, fallback: number, minimum: number): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(minimum, value) : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function isSecurityError(error: unknown): boolean {
  return Boolean(
    error && typeof error === "object" && "name" in error && error.name === "SecurityError",
  );
}
