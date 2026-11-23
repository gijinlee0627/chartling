import type { CandleTarget, CandleTargetProvider } from "../types";
import {
  createCandleTargetFromBodyRect,
  type AutomaticCandleTargetListener,
  type AutomaticCandleTargetSnapshot,
  type PageSpaceCandleBodyRect,
} from "./CanvasCandleTargetProvider";
import type { CandleDirection } from "./canvasCandleDetector";

export interface SvgCandleTargetProviderOptions {
  /** Extension host to exclude when the overlay itself contains SVG controls. */
  readonly overlayHost?: HTMLElement | null;
  /** SVG attributes update with live prices, but a low-frequency scan is enough. */
  readonly scanIntervalMs?: number;
  /** Dependency-injection seam used by tests and non-top-level documents. */
  readonly document?: Document;
}

export interface TossSvgCandleCandidate {
  readonly bodyRect: PageSpaceCandleBodyRect;
  readonly direction: Exclude<CandleDirection, "unknown">;
}

interface DomTossSvgCandleCandidate extends TossSvgCandleCandidate {
  readonly element: SVGRectElement;
  readonly viewportRight: number;
}

const ADAPTER_NAME = "toss-svg-dom";
const DEFAULT_SCAN_INTERVAL_MS = 400;
const TARGET_EPSILON_CSS_PX = 0.25;
const MIN_CANDLES_PER_SERIES = 3;

const INITIAL_SNAPSHOT: AutomaticCandleTargetSnapshot = {
  status: "scanning",
  target: null,
  confidence: 0,
  adapterName: ADAPTER_NAME,
  bodyRect: null,
  direction: null,
};

const PAUSED_SNAPSHOT: AutomaticCandleTargetSnapshot = {
  ...INITIAL_SNAPSHOT,
  status: "paused",
};

/**
 * Tracks Toss Securities' card charts. Those charts render each candle as an
 * SVG group (colored body rect + same-colored wick line), not to a canvas.
 * Reading the transformed DOM rectangle is both cheaper and more exact than a
 * screenshot/pixel fallback.
 */
export class SvgCandleTargetProvider implements CandleTargetProvider {
  private readonly overlayHost: HTMLElement | null;
  private readonly scanIntervalMs: number;
  private readonly targetDocument: Document | null;
  private readonly targetWindow: (Window & typeof globalThis) | null;
  private readonly supportedPage: boolean;
  private readonly listeners = new Set<AutomaticCandleTargetListener>();

  private snapshot: AutomaticCandleTargetSnapshot = INITIAL_SNAPSHOT;
  private scanTimer: number | null = null;
  private scanDueAt = Number.POSITIVE_INFINITY;
  private mutationObserver: MutationObserver | null = null;
  private running = false;

  constructor(options: SvgCandleTargetProviderOptions = {}) {
    this.targetDocument = options.document
      ?? (typeof document === "undefined" ? null : document);
    this.targetWindow = this.targetDocument?.defaultView
      ?? (typeof window === "undefined" ? null : window);
    this.overlayHost = options.overlayHost ?? null;
    this.scanIntervalMs = positiveNumber(
      options.scanIntervalMs,
      DEFAULT_SCAN_INTERVAL_MS,
      100,
    );
    this.supportedPage = isTossSecuritiesPage(
      this.targetDocument?.location?.href,
      this.targetDocument?.referrer,
    );

    if (!this.targetDocument || !this.targetWindow || !this.supportedPage) {
      this.snapshot = {
        ...INITIAL_SNAPSHOT,
        status: "unsupported",
        adapterName: null,
      };
    }
  }

  getTarget(): CandleTarget | null {
    const target = this.snapshot.target;
    return target
      ? {
        coordinateSpace: "page",
        center: { ...target.center },
        height: target.height,
      }
      : null;
  }

  getSnapshot = (): AutomaticCandleTargetSnapshot => this.snapshot;

  subscribe = (listener: AutomaticCandleTargetListener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    if (this.running || !this.supportedPage || !this.targetWindow) return;
    this.running = true;
    this.installObservers();
    this.publish({ ...INITIAL_SNAPSHOT });
    if (!this.targetDocument?.hidden) this.queueScan(0);
  }

  stop(): void {
    if (!this.supportedPage) return;
    this.running = false;
    this.cancelScan();
    this.removeObservers();
    this.publish(PAUSED_SNAPSHOT);
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  private installObservers(): void {
    const targetDocument = this.targetDocument;
    const targetWindow = this.targetWindow;
    if (!targetDocument || !targetWindow) return;

    if (typeof targetWindow.MutationObserver === "function") {
      this.mutationObserver = new targetWindow.MutationObserver(() => {
        this.queueScan(40);
      });
      const root = targetDocument.documentElement ?? targetDocument.body;
      if (root) {
        this.mutationObserver.observe(root, {
          childList: true,
          subtree: true,
        });
      }
    }

    targetDocument.addEventListener("visibilitychange", this.handleVisibilityChange);
    targetWindow.addEventListener("resize", this.handleViewportChange, { passive: true });
    targetWindow.addEventListener("scroll", this.handleViewportChange, {
      capture: true,
      passive: true,
    });
    targetWindow.visualViewport?.addEventListener(
      "resize",
      this.handleViewportChange,
      { passive: true },
    );
    targetWindow.visualViewport?.addEventListener(
      "scroll",
      this.handleViewportChange,
      { passive: true },
    );
  }

  private removeObservers(): void {
    const targetDocument = this.targetDocument;
    const targetWindow = this.targetWindow;
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
    if (!targetDocument || !targetWindow) return;

    targetDocument.removeEventListener(
      "visibilitychange",
      this.handleVisibilityChange,
    );
    targetWindow.removeEventListener("resize", this.handleViewportChange);
    targetWindow.removeEventListener("scroll", this.handleViewportChange, true);
    targetWindow.visualViewport?.removeEventListener(
      "resize",
      this.handleViewportChange,
    );
    targetWindow.visualViewport?.removeEventListener(
      "scroll",
      this.handleViewportChange,
    );
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.targetDocument?.hidden) {
      this.cancelScan();
      this.publish({ ...INITIAL_SNAPSHOT });
      return;
    }
    this.queueScan(0);
  };

  private readonly handleViewportChange = (): void => {
    this.queueScan(0);
  };

  private queueScan(delayMs: number): void {
    const targetWindow = this.targetWindow;
    if (!this.running || !targetWindow || this.targetDocument?.hidden) return;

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

  private cancelScan(): void {
    if (this.scanTimer !== null && this.targetWindow) {
      this.targetWindow.clearTimeout(this.scanTimer);
    }
    this.scanTimer = null;
    this.scanDueAt = Number.POSITIVE_INFINITY;
  }

  private runScan(): void {
    if (!this.running || !this.targetWindow || this.targetDocument?.hidden) return;
    const candidate = findLatestTossSvgCandle(
      this.targetDocument!,
      this.targetWindow,
      this.overlayHost,
    );

    if (candidate) {
      this.publish({
        status: "tracking",
        target: createCandleTargetFromBodyRect(candidate.bodyRect),
        confidence: 0.99,
        adapterName: ADAPTER_NAME,
        bodyRect: candidate.bodyRect,
        direction: candidate.direction,
      });
    } else {
      this.publish({
        status: "not-found",
        target: null,
        confidence: 0,
        adapterName: ADAPTER_NAME,
        bodyRect: null,
        direction: null,
      });
    }
    this.queueScan(this.scanIntervalMs);
  }

  private publish(next: AutomaticCandleTargetSnapshot): void {
    if (sameSnapshot(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener(next);
  }
}

/** Maps Toss' red/up and blue/down design-token paint values. */
export function classifyTossCandlePaint(
  paint: string | null | undefined,
): Exclude<CandleDirection, "unknown"> | null {
  const normalized = (paint ?? "").trim().toLowerCase();
  if (/adaptive-color-red\d+/.test(normalized)) return "up";
  if (/adaptive-color-blue\d+/.test(normalized)) return "down";
  return null;
}

/** Chooses the rightmost body after DOM structure and visibility validation. */
export function selectRightmostTossSvgCandle<T extends TossSvgCandleCandidate>(
  candidates: readonly T[],
): T | null {
  let latest: T | null = null;
  for (const candidate of candidates) {
    const rect = candidate.bodyRect;
    if (!isPositiveFinite(rect.width) || !isPositiveFinite(rect.height)) continue;
    if (!latest) {
      latest = candidate;
      continue;
    }
    const right = rect.x + rect.width;
    const latestRight = latest.bodyRect.x + latest.bodyRect.width;
    if (right > latestRight || (near(right, latestRight) && rect.x > latest.bodyRect.x)) {
      latest = candidate;
    }
  }
  return latest;
}

export function isTossSecuritiesPage(
  locationHref: string | null | undefined,
  referrer: string | null | undefined,
): boolean {
  return hasHostname(locationHref, "tossinvest.com")
    || hasHostname(referrer, "tossinvest.com");
}

function findLatestTossSvgCandle(
  targetDocument: Document,
  targetWindow: Window & typeof globalThis,
  overlayHost: HTMLElement | null,
): DomTossSvgCandleCandidate | null {
  let best: { readonly candidate: DomTossSvgCandleCandidate; readonly score: number } | null = null;

  for (const svg of collectOpenShadowSvgs(targetDocument)) {
    if (isExtensionElement(svg, overlayHost)) continue;
    const svgRect = svg.getBoundingClientRect();
    const visibleSvgWidth = visibleLength(svgRect.left, svgRect.right, targetWindow.innerWidth);
    const visibleSvgHeight = visibleLength(svgRect.top, svgRect.bottom, targetWindow.innerHeight);
    if (visibleSvgWidth <= 0 || visibleSvgHeight <= 0 || isHidden(svg, targetWindow)) continue;

    const candidates: DomTossSvgCandleCandidate[] = [];
    for (const body of svg.querySelectorAll<SVGRectElement>("rect[fill]")) {
      const direction = classifyTossCandlePaint(body.getAttribute("fill"));
      if (!direction || !body.isConnected || isHidden(body, targetWindow)) continue;
      const group = body.closest("g");
      if (!group || !hasMatchingTossWick(group, direction)) continue;

      const rect = body.getBoundingClientRect();
      if (
        !isPositiveFinite(rect.width)
        || !isPositiveFinite(rect.height)
        || visibleLength(rect.left, rect.right, targetWindow.innerWidth) <= 0
        || visibleLength(rect.top, rect.bottom, targetWindow.innerHeight) <= 0
      ) continue;

      candidates.push({
        element: body,
        viewportRight: rect.right,
        bodyRect: {
          x: rect.left + finiteOrZero(targetWindow.scrollX),
          y: rect.top + finiteOrZero(targetWindow.scrollY),
          width: rect.width,
          height: rect.height,
        },
        direction,
      });
    }

    if (candidates.length < MIN_CANDLES_PER_SERIES) continue;
    const latest = candidates.reduce((current, candidate) => (
      candidate.viewportRight > current.viewportRight ? candidate : current
    ));
    const score = visibleSvgWidth * visibleSvgHeight
      + Math.min(candidates.length, 200) * 50;
    if (!best || score > best.score) best = { candidate: latest, score };
  }

  return best?.candidate ?? null;
}

function hasMatchingTossWick(
  group: Element,
  direction: Exclude<CandleDirection, "unknown">,
): boolean {
  for (const line of group.querySelectorAll("line[stroke]")) {
    if (classifyTossCandlePaint(line.getAttribute("stroke")) === direction) {
      return true;
    }
  }
  return false;
}

function collectOpenShadowSvgs(targetDocument: Document): SVGSVGElement[] {
  const svgs: SVGSVGElement[] = [];
  const seenSvgs = new Set<SVGSVGElement>();
  const roots: Array<Document | ShadowRoot> = [targetDocument];
  const seenRoots = new Set<Document | ShadowRoot>();

  while (roots.length > 0) {
    const root = roots.shift();
    if (!root || seenRoots.has(root)) continue;
    seenRoots.add(root);
    for (const svg of root.querySelectorAll<SVGSVGElement>("svg")) {
      if (!seenSvgs.has(svg)) {
        seenSvgs.add(svg);
        svgs.push(svg);
      }
    }
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
    }
  }
  return svgs;
}

function isExtensionElement(
  element: Element,
  overlayHost: HTMLElement | null,
): boolean {
  if (overlayHost && (element === overlayHost || overlayHost.contains(element))) {
    return true;
  }
  if (element.closest("[data-chartling-extension]")) return true;
  const root = element.getRootNode();
  return root instanceof ShadowRoot
    && root.host.hasAttribute("data-chartling-extension");
}

function isHidden(
  element: Element,
  targetWindow: Window & typeof globalThis,
): boolean {
  const style = targetWindow.getComputedStyle(element);
  return style.display === "none"
    || style.visibility === "hidden"
    || Number.parseFloat(style.opacity || "1") <= 0.01;
}

function visibleLength(start: number, end: number, viewportLength: number): number {
  return Math.max(0, Math.min(end, viewportLength) - Math.max(start, 0));
}

function sameSnapshot(
  left: AutomaticCandleTargetSnapshot,
  right: AutomaticCandleTargetSnapshot,
): boolean {
  if (
    left.status !== right.status
    || left.adapterName !== right.adapterName
    || left.direction !== right.direction
    || Math.abs(left.confidence - right.confidence) > 0.001
  ) return false;
  if (!left.bodyRect || !right.bodyRect || !left.target || !right.target) {
    return left.bodyRect === right.bodyRect && left.target === right.target;
  }
  return near(left.bodyRect.x, right.bodyRect.x)
    && near(left.bodyRect.y, right.bodyRect.y)
    && near(left.bodyRect.width, right.bodyRect.width)
    && near(left.bodyRect.height, right.bodyRect.height);
}

function hasHostname(
  value: string | null | undefined,
  siteHostname: string,
): boolean {
  if (!value) return false;
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === siteHostname || hostname.endsWith(`.${siteHostname}`);
  } catch {
    return false;
  }
}

function positiveNumber(
  value: number | undefined,
  fallback: number,
  minimum: number,
): number {
  return value !== undefined && Number.isFinite(value)
    ? Math.max(minimum, value)
    : fallback;
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= TARGET_EPSILON_CSS_PX;
}
