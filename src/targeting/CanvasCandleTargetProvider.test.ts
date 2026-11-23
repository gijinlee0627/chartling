import { afterEach, describe, expect, it, vi } from "vitest";
import type { BitmapRect, RgbaBitmap } from "./canvasCandleDetector";
import {
  CandleTrackStabilizer,
  CanvasCandleTargetProvider,
  calculateReadCrop,
  chooseSampleScale,
  classifyBinanceCanvasLayer,
  classifyCanvasRoleHintText,
  isCanvasHeightEligibleForLayer,
  isPlausibleCandleContinuation,
  isTradingViewChartAccessibilityLabel,
  projectBitmapBodyRectToPage,
  projectSourceBitmapRectToSample,
  rankDetection,
  restoreSampledBitmapRect,
  type AutomaticCandleTargetSnapshot,
  type TrackObservation,
} from "./CanvasCandleTargetProvider";
import { renderSyntheticChart } from "./syntheticChart";

const domRect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
  toJSON: () => ({}),
});

describe("CandleTrackStabilizer", () => {
  const canvasA = { id: "a" };
  const canvasB = { id: "b" };
  const observation = (
    x: number,
    source: object = canvasA,
    overrides: Partial<TrackObservation<object>> = {},
  ): TrackObservation<object> => ({
    source,
    bitmapWidth: 600,
    bitmapHeight: 300,
    rect: { x, y: 100, width: 5, height: 12 },
    pitch: 8,
    confidence: 0.9,
    ...overrides,
  });

  it("accepts the first observation immediately", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    expect(stabilizer.observe(observation(400))).toBe("accept");
    expect(stabilizer.tracked?.rect.x).toBe(400);
  });

  it("follows the same candle and the next slots immediately", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    // The body collapses to a doji at its open edge.
    expect(stabilizer.observe(observation(401, canvasA, {
      rect: { x: 401, y: 100, width: 5, height: 1 },
    }))).toBe("accept");
    expect(stabilizer.observe(observation(409))).toBe("accept");
    expect(stabilizer.observe(observation(425))).toBe("accept");
    expect(stabilizer.tracked?.rect.x).toBe(425);
  });

  it("requires three consecutive confirmations for a jump to the left", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    expect(stabilizer.observe(observation(300))).toBe("hold");
    expect(stabilizer.observe(observation(300))).toBe("hold");
    expect(stabilizer.tracked?.rect.x).toBe(400);
    expect(stabilizer.observe(observation(300))).toBe("accept");
    expect(stabilizer.tracked?.rect.x).toBe(300);
  });

  it("never switches on alternating single-frame glitches", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    for (let i = 0; i < 6; i += 1) {
      stabilizer.observe(observation(i % 2 === 0 ? 250 : 520));
      stabilizer.observe(observation(400));
    }
    expect(stabilizer.tracked?.rect.x).toBe(400);
  });

  it("recovers from a wrong lock once a stable answer is observed", () => {
    // The old provider pinned a wrongly acquired target forever. A stable,
    // repeated detection elsewhere must always win within a few scans.
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(560));
    let decisions = 0;
    while (stabilizer.tracked?.rect.x !== 300 && decisions < 5) {
      stabilizer.observe(observation(300));
      decisions += 1;
    }
    expect(stabilizer.tracked?.rect.x).toBe(300);
    expect(decisions).toBeLessThanOrEqual(3);
  });

  it("does not jump to a shape far below in the same slot on a glitch", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    const volumeBar = observation(400, canvasA, { rect: { x: 400, y: 250, width: 5, height: 40 } });
    expect(stabilizer.observe(volumeBar)).toBe("hold");
    expect(stabilizer.observe(observation(400))).toBe("accept");
    expect(stabilizer.observe(volumeBar)).toBe("hold");
    expect(stabilizer.tracked?.rect.y).toBe(100);
  });

  it("never switches when a candle and a volume bar alternate at one x", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    for (let i = 0; i < 10; i += 1) {
      stabilizer.observe(observation(400, canvasA, { rect: { x: 400, y: 250, width: 5, height: 40 } }));
      stabilizer.observe(observation(400, canvasA, { rect: { x: 400, y: 30, width: 5, height: 8 } }));
    }
    expect(stabilizer.tracked?.rect.y).toBe(100);
  });

  it("does not jump to the next slot far away vertically on a glitch", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    expect(stabilizer.observe(observation(409, canvasA, {
      rect: { x: 409, y: 260, width: 5, height: 10 },
    }))).toBe("hold");
    expect(stabilizer.tracked?.rect.x).toBe(400);
  });

  it("switches canvases only after confirmation", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    expect(stabilizer.observe(observation(200, canvasB))).toBe("hold");
    expect(stabilizer.observe(observation(200, canvasB))).toBe("hold");
    expect(stabilizer.observe(observation(200, canvasB))).toBe("accept");
    expect(stabilizer.tracked?.source).toBe(canvasB);
  });

  it("holds through brief misses, then drops the target", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    expect(stabilizer.observe(null)).toBe("hold");
    expect(stabilizer.observe(null)).toBe("hold");
    expect(stabilizer.observe(null)).toBe("drop");
    expect(stabilizer.tracked).toBeNull();
    expect(stabilizer.observe(null)).toBe("none");
  });

  it("compares across a bitmap resize in the new coordinate space", () => {
    const stabilizer = new CandleTrackStabilizer<object>();
    stabilizer.observe(observation(400));
    expect(stabilizer.observe(observation(800, canvasA, {
      bitmapWidth: 1_200,
      bitmapHeight: 600,
      rect: { x: 800, y: 200, width: 10, height: 24 },
      pitch: 16,
    }))).toBe("accept");
  });
});

describe("isPlausibleCandleContinuation", () => {
  const previous = { x: 400, y: 100, width: 6, height: 20 };

  it("accepts the same slot with any body height", () => {
    expect(isPlausibleCandleContinuation(previous, { x: 401, y: 30, width: 6, height: 1 }, 9)).toBe(true);
  });

  it("accepts the series advancing up to two and a half pitches", () => {
    expect(isPlausibleCandleContinuation(previous, { x: 409, y: 90, width: 6, height: 8 }, 9)).toBe(true);
    expect(isPlausibleCandleContinuation(previous, { x: 422, y: 90, width: 6, height: 8 }, 9)).toBe(true);
  });

  it("rejects moves to the left, far jumps and much wider shapes", () => {
    expect(isPlausibleCandleContinuation(previous, { x: 380, y: 100, width: 6, height: 20 }, 9)).toBe(false);
    expect(isPlausibleCandleContinuation(previous, { x: 470, y: 100, width: 6, height: 20 }, 9)).toBe(false);
    expect(isPlausibleCandleContinuation(previous, { x: 400, y: 100, width: 40, height: 14 }, 9)).toBe(false);
  });
});

describe("read crop and coordinate projection", () => {
  it("keeps the right three quarters of a fully visible canvas", () => {
    expect(calculateReadCrop(1_000, 500, domRect(0, 0, 1_000, 500), 1_000, 500))
      .toEqual({ x: 250, y: 0, width: 750, height: 500 });
  });

  it("clips the read to the visible viewport area", () => {
    expect(calculateReadCrop(2_000, 1_000, domRect(-200, 100, 1_000, 500), 600, 400))
      .toEqual({ x: 500, y: 0, width: 1_100, height: 600 });
    expect(calculateReadCrop(1_000, 500, domRect(1_200, 0, 1_000, 500), 1_000, 800)).toBeNull();
  });

  it("never downsamples below one sample pixel per CSS pixel", () => {
    expect(chooseSampleScale(4_000, 2_000, 2, 1_000_000)).toBeCloseTo(0.5);
    expect(chooseSampleScale(600, 300, 1, 1_000_000)).toBe(1);
  });

  it("round-trips a body through crop and downsample coordinates", () => {
    const crop = { x: 300, y: 10, width: 900, height: 600 };
    const source = { x: 960, y: 210, width: 12, height: 30 };
    const sample = projectSourceBitmapRectToSample(source, crop, 450, 300);
    expect(sample).toEqual({ x: 330, y: 100, width: 6, height: 15 });
    expect(restoreSampledBitmapRect(sample, crop, 450, 300)).toEqual(source);
  });

  it("projects a bitmap body to page space through DPR, layout and scroll", () => {
    const projected = projectBitmapBodyRectToPage(
      { x: 740, y: 120, width: 32, height: 48 },
      2_400,
      1_200,
      domRect(20, 40, 1_200, 600),
      80,
      160,
    );
    expect(projected.bodyRect).toEqual({ x: 470, y: 260, width: 16, height: 24 });
    expect(projected.target.center).toEqual({ x: 478, y: 272 });
    expect(projected.surfaceRect).toEqual({ x: 100, y: 200, width: 1_200, height: 600 });
  });
});

describe("canvas role classification", () => {
  it("separates price, indicator and chrome hints", () => {
    expect(classifyCanvasRoleHintText("kline scene price")).toMatchObject({ priceSeriesHint: true });
    expect(classifyCanvasRoleHintText("pane volume histogram")).toMatchObject({ indicatorHint: true });
    expect(classifyCanvasRoleHintText("crosshair overlay")).toMatchObject({ nonDataLayerHint: true });
    expect(classifyCanvasRoleHintText("chart container")).toEqual({
      priceSeriesHint: false,
      indicatorHint: false,
      nonDataLayerHint: false,
    });
  });

  it("recognizes localized TradingView chart labels", () => {
    for (const label of ["Chart for BTCUSDT", "비트코인 차트", "チャート", "图表"]) {
      expect(isTradingViewChartAccessibilityLabel(label)).toBe(true);
    }
    expect(isTradingViewChartAccessibilityLabel("Last price")).toBe(false);
  });

  it("classifies TradingView and Binance canvas stacks", () => {
    expect(classifyBinanceCanvasLayer("pane-canvas", "", true)).toBe("tradingview-price-pane");
    expect(classifyBinanceCanvasLayer("pane-canvas", "", false)).toBe("non-data");
    expect(classifyBinanceCanvasLayer("pane-top-canvas", "", false)).toBe("non-data");
    expect(classifyBinanceCanvasLayer(null, "", true)).toBe("tradingview-price-pane");
    expect(classifyBinanceCanvasLayer(null, "", false, true, true)).toBe("non-data");
    expect(classifyBinanceCanvasLayer(null, "scene", false)).toBe("original-price-scene");
    expect(classifyBinanceCanvasLayer(null, "frame", false)).toBe("non-data");
    expect(classifyBinanceCanvasLayer(null, "", false)).toBe("other");
  });

  it("admits a compact TradingView price pane but not a short generic canvas", () => {
    expect(isCanvasHeightEligibleForLayer(45, "tradingview-price-pane")).toBe(true);
    expect(isCanvasHeightEligibleForLayer(22, "tradingview-price-pane")).toBe(false);
    expect(isCanvasHeightEligibleForLayer(45, "other")).toBe(false);
  });

  it("ranks stronger series evidence and proven price layers higher", () => {
    const weak = rankDetection({ confidence: 0.6, priceSeriesConfidence: 0.4 }, { score: 5, isPriceLayer: false });
    const strong = rankDetection({ confidence: 0.95, priceSeriesConfidence: 1 }, { score: 5, isPriceLayer: false });
    const proven = rankDetection({ confidence: 0.95, priceSeriesConfidence: 1 }, { score: 5, isPriceLayer: true });
    expect(strong).toBeGreaterThan(weak);
    expect(proven).toBeGreaterThan(strong);
  });
});

/* ------------------------------------------------------------------------ */
/* Provider integration on a fake DOM                                       */
/* ------------------------------------------------------------------------ */

interface FakeChart {
  bitmap: RgbaBitmap;
  readonly provider: CanvasCandleTargetProvider;
  readonly snapshots: AutomaticCandleTargetSnapshot[];
}

interface ExtraCanvas {
  readonly bitmap: RgbaBitmap;
  readonly left: number;
  readonly top: number;
  readonly className: string;
}

function fakeWidget() {
  const members: object[] = [];
  return {
    members,
    id: "",
    className: "chart-widget",
    tagName: "DIV",
    parentElement: null,
    get children() { return members; },
    getAttribute: () => null,
    contains: (element: object) => members.includes(element),
  };
}

function fakeCanvas(
  bitmap: () => RgbaBitmap,
  rect: () => ReturnType<typeof domRect>,
  className: string,
  widget: ReturnType<typeof fakeWidget>,
) {
  const canvas = {
    get width() { return bitmap().width; },
    get height() { return bitmap().height; },
    get pixels() { return bitmap(); },
    isConnected: true,
    id: "",
    className,
    tagName: "CANVAS",
    parentElement: widget,
    shadowRoot: null,
    getAttribute: () => null,
    closest: () => null,
    getRootNode: () => null,
    getBoundingClientRect: rect,
  };
  widget.members.push(canvas);
  return canvas;
}

function createFakeChartPage(
  initial: RgbaBitmap,
  layout = { left: 40, top: 120, dpr: 1, scrollX: 0, scrollY: 0 },
  extras: readonly ExtraCanvas[] = [],
  page$: { href: string; className: string; topmost?: (canvases: readonly object[]) => object } = {
    href: "https://charts.example.com/",
    className: "chart-canvas",
  },
): FakeChart {
  const page: { bitmap: RgbaBitmap } = { bitmap: initial };
  const cssWidth = initial.width / layout.dpr;
  const cssHeight = initial.height / layout.dpr;
  const widget = fakeWidget();
  const chartCanvas = fakeCanvas(
    () => page.bitmap,
    () => domRect(layout.left, layout.top, cssWidth, cssHeight),
    page$.className,
    widget,
  );
  const canvases = [
    chartCanvas,
    ...extras.map((extra) => fakeCanvas(
      () => extra.bitmap,
      () => domRect(extra.left, extra.top, extra.bitmap.width, extra.bitmap.height),
      extra.className,
      widget,
    )),
  ];
  let drawn: { source: { pixels: RgbaBitmap }; sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } | null = null;
  const context = {
    setTransform: () => undefined,
    clearRect: () => undefined,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    imageSmoothingEnabled: false,
    drawImage: (
      source: { pixels: RgbaBitmap }, sx: number, sy: number, sw: number, sh: number,
      _dx: number, _dy: number, dw: number, dh: number,
    ) => {
      drawn = { source, sx, sy, sw, sh, dw, dh };
    },
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      const source = drawn?.source.pixels ?? page.bitmap;
      const data = new Uint8ClampedArray(width * height * 4);
      if (drawn) {
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const sx = Math.floor(drawn.sx + (x * drawn.sw) / drawn.dw);
            const sy = Math.floor(drawn.sy + (y * drawn.sh) / drawn.dh);
            const from = (sy * source.width + sx) * 4;
            data.set(source.data.subarray(from, from + 4), (y * width + x) * 4);
          }
        }
      }
      return { width, height, data };
    },
  };
  const scratch = { width: 0, height: 0, getContext: () => context };
  const fakeWindow = {
    innerWidth: 1_600,
    innerHeight: 1_000,
    scrollX: layout.scrollX,
    scrollY: layout.scrollY,
    performance: { now: () => Date.now() },
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
    requestAnimationFrame: (callback: () => void) => setTimeout(callback, 16),
    cancelAnimationFrame: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    visualViewport: null,
  };
  const fakeDocument = {
    hidden: false,
    location: { href: page$.href },
    referrer: "",
    defaultView: fakeWindow,
    documentElement: {},
    body: {},
    createElement: () => scratch,
    querySelectorAll: (selector: string) => (selector === "canvas" ? canvases : []),
    ...(page$.topmost ? { elementsFromPoint: () => [page$.topmost!(canvases)] } : {}),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const provider = new CanvasCandleTargetProvider({ document: fakeDocument as unknown as Document });
  const snapshots: AutomaticCandleTargetSnapshot[] = [];
  provider.subscribe((snapshot) => snapshots.push(snapshot));
  return {
    get bitmap() { return page.bitmap; },
    set bitmap(next: RgbaBitmap) { page.bitmap = next; },
    provider,
    snapshots,
  };
}

function expectBodyAt(snapshot: AutomaticCandleTargetSnapshot, body: BitmapRect, left: number, top: number) {
  expect(snapshot.status).toBe("tracking");
  expect(snapshot.bodyRect?.x).toBe(left + body.x);
  expect(Math.abs(snapshot.bodyRect!.y - (top + body.y))).toBeLessThanOrEqual(1);
  expect(snapshot.bodyRect?.width).toBe(body.width);
}

describe("CanvasCandleTargetProvider on a live chart page", () => {
  afterEach(() => vi.useRealTimers());

  it("tracks the newest candle and follows a redrawn chart within a second", () => {
    vi.useFakeTimers();
    const first = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const page = createFakeChartPage(first.bitmap);
    page.provider.start();
    vi.advanceTimersByTime(10);
    expectBodyAt(page.provider.getSnapshot(), first.latestBody, 40, 120);

    // The chart redraws with a different series: the provider follows on the
    // next scan without a continuity lock holding it back.
    const second = renderSyntheticChart({ seed: 13, width: 640, height: 320 });
    page.bitmap = second.bitmap;
    vi.advanceTimersByTime(1_200);
    expectBodyAt(page.provider.getSnapshot(), second.latestBody, 40, 120);
    page.provider.dispose();
  });

  it("holds the target through a brief blank redraw and drops it after a real loss", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const page = createFakeChartPage(chart.bitmap);
    page.provider.start();
    vi.advanceTimersByTime(10);
    expect(page.provider.getSnapshot().status).toBe("tracking");

    page.bitmap = { width: chart.bitmap.width, height: chart.bitmap.height, data: new Uint8ClampedArray(chart.bitmap.data.length) };
    vi.advanceTimersByTime(260);
    expect(page.provider.getSnapshot().status).toBe("tracking");
    vi.advanceTimersByTime(2_000);
    expect(page.provider.getSnapshot().status).toBe("not-found");
    expect(page.provider.getTarget()).toBeNull();
    page.provider.dispose();
  });

  it("projects a high-DPR canvas into CSS page coordinates", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 12, width: 560, height: 300, dpr: 2 });
    const page = createFakeChartPage(chart.bitmap, { left: 10, top: 50, dpr: 2, scrollX: 0, scrollY: 0 });
    page.provider.start();
    vi.advanceTimersByTime(10);
    const snapshot = page.provider.getSnapshot();
    const expected = chart.latestBody;
    expect(snapshot.status).toBe("tracking");
    expect(Math.abs(snapshot.bodyRect!.x - (10 + expected.x / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(snapshot.bodyRect!.y - (50 + expected.y / 2))).toBeLessThanOrEqual(1);
    page.provider.dispose();
  });

  it("publishes paused and clears geometry when stopped", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const page = createFakeChartPage(chart.bitmap);
    page.provider.start();
    vi.advanceTimersByTime(10);
    page.provider.stop();
    expect(page.provider.getSnapshot()).toMatchObject({ status: "paused", target: null, bodyRect: null });
    page.provider.dispose();
  });

  it("never falls back to a tall order-book panel when the chart reads blank", () => {
    // A WebGL chart canvas reads back as transparent pixels to an extension.
    vi.useFakeTimers();
    const blank = { width: 640, height: 320, data: new Uint8ClampedArray(640 * 320 * 4) };
    const panel = renderSyntheticChart({ seed: 13, width: 300, height: 620 });
    const page = createFakeChartPage(blank, undefined, [
      { bitmap: panel.bitmap, left: 700, top: 60, className: "orderbook" },
    ]);
    page.provider.start();
    vi.advanceTimersByTime(4_000);
    expect(page.provider.getSnapshot().status).toBe("not-found");
    page.provider.dispose();
  });

  it("follows the main chart, never a tall order-book panel beside it", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    // Worst case: the side panel even contains candle-like marks.
    const panel = renderSyntheticChart({ seed: 13, width: 300, height: 620 });
    const page = createFakeChartPage(chart.bitmap, undefined, [
      { bitmap: panel.bitmap, left: 700, top: 60, className: "orderbook" },
    ]);
    page.provider.start();
    vi.advanceTimersByTime(4_000);
    expectBodyAt(page.provider.getSnapshot(), chart.latestBody, 40, 120);
    page.provider.dispose();
  });

  it("uses only Binance's proven price scene when one is present", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const widget = renderSyntheticChart({ seed: 13, width: 900, height: 360 });
    const page = createFakeChartPage(
      chart.bitmap,
      undefined,
      [{ bitmap: widget.bitmap, left: 700, top: 500, className: "promo-chart" }],
      { href: "https://www.binance.com/en/trade/BTC_USDT", className: "scene" },
    );
    page.provider.start();
    vi.advanceTimersByTime(4_000);
    expectBodyAt(page.provider.getSnapshot(), chart.latestBody, 40, 120);
    page.provider.dispose();
  });

  it("keeps tracking under a transparent interaction layer or tooltip", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const overlayDiv = { tagName: "DIV", closest: () => null };
    const page = createFakeChartPage(chart.bitmap, undefined, [], {
      href: "https://charts.example.com/",
      className: "chart-canvas",
      topmost: () => overlayDiv,
    });
    page.provider.start();
    vi.advanceTimersByTime(10);
    expectBodyAt(page.provider.getSnapshot(), chart.latestBody, 40, 120);
    page.provider.dispose();
  });

  it("ignores a chart canvas hidden behind another chart surface", () => {
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const panel = { tagName: "CANVAS", closest: () => null };
    const covered = createFakeChartPage(chart.bitmap, undefined, [], {
      href: "https://charts.example.com/",
      className: "chart-canvas",
      topmost: () => panel,
    });
    covered.provider.start();
    vi.advanceTimersByTime(2_000);
    expect(covered.provider.getSnapshot().status).toBe("not-found");
    covered.provider.dispose();

    const visible = createFakeChartPage(chart.bitmap, undefined, [], {
      href: "https://charts.example.com/",
      className: "chart-canvas",
      topmost: (canvases) => canvases[0],
    });
    visible.provider.start();
    vi.advanceTimersByTime(10);
    expectBodyAt(visible.provider.getSnapshot(), chart.latestBody, 40, 120);
    visible.provider.dispose();
  });

  it("reads live candles painted on a separate layer above the history", () => {
    // Charts often cache history on one canvas and paint the live candles on
    // another layer stacked on top. Reading only the base layer would report
    // the candle just before the live ones: a "middle" candle.
    vi.useFakeTimers();
    const chart = renderSyntheticChart({ seed: 5, width: 640, height: 320 });
    const { width, height, data } = chart.bitmap;
    const split = chart.latestBody.x - chart.pitch * 2;
    const history = new Uint8ClampedArray(data);
    const live = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = Math.floor(split); x < width; x += 1) {
        const i = (y * width + x) * 4;
        live.set(data.subarray(i, i + 4), i);
        history.fill(0, i, i + 4);
      }
    }
    const page = createFakeChartPage(
      { width, height, data: history },
      undefined,
      [{ bitmap: { width, height, data: live }, left: 40, top: 120, className: "mark" }],
      { href: "https://www.binance.com/en/trade/NVDA_USDT", className: "scene" },
    );
    page.provider.start();
    vi.advanceTimersByTime(10);
    expectBodyAt(page.provider.getSnapshot(), chart.latestBody, 40, 120);
    page.provider.dispose();
  });
});
