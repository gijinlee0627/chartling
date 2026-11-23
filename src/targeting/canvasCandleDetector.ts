/**
 * Generic candlestick-body detector for chart bitmaps.
 *
 * The detector does not rely on site rules. It finds the latest candle from
 * the structure every candlestick chart shares:
 *
 * 1. Background estimation. Every pixel that differs clearly from the
 *    dominant background color is treated as ink. Faint gridlines are not ink,
 *    but a lenient mask keeps them for plot-structure analysis.
 * 2. Horizontal runs. Each row is split into runs of similarly colored ink.
 * 3. Bars. Runs with the same color and the same x-extent on consecutive rows
 *    stack into a filled rectangle. Interruptions left by overlay lines
 *    crossing a body are bridged. Staircases left by sloped lines are removed.
 * 4. Plot structure. Horizontal gridlines that all stop at one x reveal an
 *    in-bitmap price axis. Thin full-height columns are vertical gridlines.
 * 5. Wicks. A thin, perfectly vertical stroke centered on a bar, of any color,
 *    is measured above and below it. Gridline segments never count.
 * 6. Rejections. Fragments of filled labels (price badges), dashes of dashed
 *    lines, and histogram bars sharing one baseline (volume, MACD) are removed.
 * 7. Series. The dominant candle width and horizontal pitch are estimated.
 *    A dynamic-programming pass links bars into grid-aligned, vertically
 *    continuous chains.
 * 8. Latest candle. The rightmost time slot holding a well-supported chain
 *    end wins. One pitch beyond it, a freshly opened doji hidden in a
 *    current-price line is recovered when it carries a wick.
 *
 * All coordinates are bitmap pixels of the supplied image.
 */

/** A rectangle in source-bitmap (not CSS) pixels. */
export interface BitmapRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The subset of ImageData used by the detector. */
export interface RgbaBitmap {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface RgbaColor extends RgbColor {
  readonly a: number;
}

export type CandleDirection = "up" | "down" | "unknown";

export interface CanvasCandleDetection {
  /** Filled candle body only. The thin vertical wick is deliberately excluded. */
  readonly bodyRect: BitmapRect;
  readonly color: RgbaColor;
  readonly direction: CandleDirection;
  /** Overall confidence, clamped to [0, 1]. */
  readonly confidence: number;
  /** Immediate cadence support: 0, one grid predecessor (0.5), or two (1). */
  readonly seriesSupport: number;
  /** Combined upper/lower wick evidence for the selected body in [0, 1]. */
  readonly wickEvidence: number;
  /** Number of chain members preceding this body. */
  readonly seriesAnchorCount: number;
  /** Price-series quality of the chain that ends at this body, in [0, 1]. */
  readonly priceSeriesConfidence: number;
  /** Estimated candle pitch in bitmap pixels, or 0 when unknown. */
  readonly pitch: number;
  /** Horizontal extent of the supporting chain as a fraction of the region width. */
  readonly seriesSpan: number;
}

export interface CanvasCandleDetectorOptions {
  /** Bitmap-pixel search bounds. Defaults to the complete source bitmap. */
  readonly searchRegion?: BitmapRect;
  /**
   * Physical bitmap pixels per CSS pixel. This scales all `*CssPx` options but
   * does not change the coordinate space of the result.
   */
  readonly devicePixelRatio?: number;
  /** Pixels below this alpha are treated as transparent. */
  readonly minAlpha?: number;
  /** HSV saturation in [0, 1] for a body to count as chromatic. */
  readonly minSaturation?: number;
  /** Minimum max(R,G,B)-min(R,G,B) for a body to count as chromatic. */
  readonly minChroma?: number;
  /** Maximum RGB distance between pixels of one filled body. */
  readonly colorTolerance?: number;
  /** Minimum RGB distance from the background for a pixel to count as ink. */
  readonly inkThreshold?: number;
  readonly minBodyWidthCssPx?: number;
  readonly maxBodyWidthCssPx?: number;
  readonly wickMaxWidthCssPx?: number;
  readonly maxWickLengthCssPx?: number;
  /** Fraction of the region reserved for an in-bitmap right price axis. */
  readonly rightAxisGutterRatio?: number;
  /** Fixed CSS width reserved for an in-bitmap right price axis. */
  readonly rightAxisGutterCssPx?: number;
  /** Fraction of the region reserved for colored annotations at the top. */
  readonly topAnnotationGutterRatio?: number;
  /**
   * Last accepted body in this bitmap's coordinate space. It is used only as
   * a small tie-breaker that keeps the same slot when evidence is equal. It
   * never overrides a better-supported newer candle.
   */
  readonly trackedBodyRect?: BitmapRect;
  /**
   * The caller has proven this bitmap is a price-candle layer. A lone
   * well-formed candle may be accepted when too few candles are visible to
   * establish a series.
   */
  readonly trustedPriceCanvas?: boolean;
  /** Accepted for API compatibility; volume filtering is always structural. */
  readonly structurallyIsolatedPriceLayer?: boolean;
  /** Lowest accepted confidence. Defaults to 0.45. */
  readonly minConfidence?: number;
  /** Optional palettes for direction classification. */
  readonly bullishColors?: readonly RgbColor[];
  readonly bearishColors?: readonly RgbColor[];
}

interface Region {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

interface Resolved {
  readonly region: Region;
  readonly dpr: number;
  readonly minAlpha: number;
  readonly minSaturation: number;
  readonly minChroma: number;
  readonly colorTolSq: number;
  readonly inkThresholdSq: number;
  readonly minBodyWidth: number;
  readonly maxBodyWidth: number;
  readonly wickMaxWidth: number;
  readonly maxWickLength: number;
  readonly maxRowGap: number;
  readonly minConfidence: number;
  readonly trusted: boolean;
  readonly tracked: BitmapRect | null;
  readonly bullish: readonly RgbColor[];
  readonly bearish: readonly RgbColor[];
}

interface Pixels {
  readonly width: number;
  readonly ink: Uint8Array;
  /** Lenient mask that also includes faint gridlines. */
  readonly faint: Uint8Array;
  /** Columns occupied by a thin full-height vertical line (gridline). */
  gridColumns: Uint8Array;
  readonly r: Uint8Array;
  readonly g: Uint8Array;
  readonly b: Uint8Array;
}

/** Per-row horizontal runs, stored flat and sorted by x within each row. */
interface Runs {
  readonly rowStart: Int32Array;
  readonly x0: Int32Array;
  readonly x1: Int32Array;
  readonly r: Uint8Array;
  readonly g: Uint8Array;
  readonly b: Uint8Array;
}

interface Bar {
  readonly x0s: number[];
  readonly x1s: number[];
  readonly y0: number;
  lastY: number;
  r: number;
  g: number;
  b: number;
  n: number;
  refX0: number;
  refX1: number;
}

interface Candidate {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  r: number;
  g: number;
  b: number;
  chromatic: boolean;
  wickUp: number;
  wickDown: number;
  capped: boolean;
  histogram: boolean;
  strong: boolean;
  quality: number;
}

interface Slot {
  readonly c: Candidate;
  best: number;
  len: number;
  strongCount: number;
  chromaticCount: number;
  prev: number;
  step: number;
}

const DEFAULT_MIN_ALPHA = 96;
const DEFAULT_COLOR_TOLERANCE = 44;
const DEFAULT_INK_THRESHOLD = 30;
const DEFAULT_MIN_SATURATION = 0.22;
const DEFAULT_MIN_CHROMA = 28;
const DEFAULT_MIN_BODY_WIDTH_CSS = 2;
const DEFAULT_MAX_BODY_WIDTH_CSS = 48;
const DEFAULT_WICK_MAX_WIDTH_CSS = 2;
const DEFAULT_MAX_WICK_LENGTH_CSS = 600;
const DEFAULT_MIN_CONFIDENCE = 0.45;
const MIN_CHAIN_LENGTH = 3;
const MONOCHROME_MIN_CHAIN = 8;

export function detectLatestCandleBody(
  bitmap: RgbaBitmap,
  options: CanvasCandleDetectorOptions = {},
): CanvasCandleDetection | null {
  const o = resolveOptions(bitmap, options);
  if (!o) return null;

  const pixels = preparePixels(bitmap, o);
  const runs = buildRuns(pixels, o);
  const bars = buildBars(runs, o);
  if (bars.length === 0) return null;

  let candidates: Candidate[] = [];
  for (const bar of bars) {
    const candidate = barToCandidate(bar, o);
    if (candidate) candidates.push(candidate);
  }
  candidates = mergeSplitBodies(candidates, pixels, o);
  candidates = removeLineFragments(candidates, o);
  for (const candidate of candidates) {
    candidate.wickUp = measureWick(candidate, -1, runs, pixels, o);
    candidate.wickDown = measureWick(candidate, 1, runs, pixels, o);
  }
  const plotRight = Math.min(
    inferPlotRightEdge(pixels, o),
    inferAxisBorder(pixels, candidates, o),
  );
  candidates = candidates.filter((c) => c.x + c.w <= plotRight + 1);
  for (const candidate of candidates) {
    candidate.capped = isCapped(candidate, runs, o) || isDashSegment(candidate, runs, o);
  }
  markHistograms(candidates, o);
  markTextLines(candidates, o);

  const eligible = candidates.filter((c) => !c.capped && !c.histogram);
  if (eligible.length === 0) return null;
  for (const candidate of eligible) scoreCandidate(candidate, o);

  return selectLatest(eligible, pixels, runs, plotRight, o);
}

/* ------------------------------------------------------------------------ */
/* Options                                                                  */
/* ------------------------------------------------------------------------ */

function resolveOptions(
  bitmap: RgbaBitmap,
  options: CanvasCandleDetectorOptions,
): Resolved | null {
  const { width, height, data } = bitmap;
  if (
    !Number.isInteger(width)
    || !Number.isInteger(height)
    || width <= 0
    || height <= 0
    || data.length < width * height * 4
  ) return null;

  const dpr = clamp(finiteOr(options.devicePixelRatio, 1), 0.25, 8);
  const search = options.searchRegion;
  let x0 = 0;
  let y0 = 0;
  let x1 = width;
  let y1 = height;
  if (search) {
    x0 = clamp(Math.floor(search.x), 0, width);
    y0 = clamp(Math.floor(search.y), 0, height);
    x1 = clamp(Math.ceil(search.x + search.width), 0, width);
    y1 = clamp(Math.ceil(search.y + search.height), 0, height);
  }

  const regionWidth = x1 - x0;
  const regionHeight = y1 - y0;
  const ratio = clamp(finiteOr(options.rightAxisGutterRatio, 0), 0, 0.5);
  const ratioGutter = ratio > 0
    ? clamp(regionWidth * ratio, 18 * dpr, 64 * dpr)
    : 0;
  const fixedGutter = Math.max(0, finiteOr(options.rightAxisGutterCssPx, 0)) * dpr;
  x1 -= Math.round(Math.min(regionWidth, Math.max(ratioGutter, fixedGutter)));
  const topRatio = clamp(finiteOr(options.topAnnotationGutterRatio, 0), 0, 0.5);
  if (topRatio > 0) {
    y0 += Math.round(clamp(regionHeight * topRatio, 12 * dpr, 48 * dpr));
  }
  if (x1 - x0 < 8 || y1 - y0 < 4) return null;

  const colorTolerance = Math.max(4, finiteOr(options.colorTolerance, DEFAULT_COLOR_TOLERANCE));
  const inkThreshold = Math.max(4, finiteOr(options.inkThreshold, DEFAULT_INK_THRESHOLD));
  const minBodyWidth = Math.max(
    2,
    Math.round(Math.max(1, finiteOr(options.minBodyWidthCssPx, DEFAULT_MIN_BODY_WIDTH_CSS)) * dpr),
  );
  const maxBodyWidth = Math.max(
    minBodyWidth,
    Math.round(finiteOr(options.maxBodyWidthCssPx, DEFAULT_MAX_BODY_WIDTH_CSS) * dpr),
  );
  return {
    region: { x0, y0, x1, y1 },
    dpr,
    minAlpha: clamp(finiteOr(options.minAlpha, DEFAULT_MIN_ALPHA), 1, 255),
    minSaturation: clamp(finiteOr(options.minSaturation, DEFAULT_MIN_SATURATION), 0, 1),
    minChroma: clamp(finiteOr(options.minChroma, DEFAULT_MIN_CHROMA), 0, 255),
    colorTolSq: colorTolerance * colorTolerance,
    inkThresholdSq: inkThreshold * inkThreshold,
    minBodyWidth,
    maxBodyWidth,
    wickMaxWidth: Math.max(
      1,
      Math.round(finiteOr(options.wickMaxWidthCssPx, DEFAULT_WICK_MAX_WIDTH_CSS) * dpr),
    ),
    maxWickLength: Math.max(
      4,
      Math.round(finiteOr(options.maxWickLengthCssPx, DEFAULT_MAX_WICK_LENGTH_CSS) * dpr),
    ),
    maxRowGap: Math.max(2, Math.round(3 * dpr)),
    minConfidence: clamp(finiteOr(options.minConfidence, DEFAULT_MIN_CONFIDENCE), 0, 1),
    trusted: options.trustedPriceCanvas === true,
    tracked: options.trackedBodyRect && isFiniteRect(options.trackedBodyRect)
      ? options.trackedBodyRect
      : null,
    bullish: options.bullishColors ?? [],
    bearish: options.bearishColors ?? [],
  };
}

/* ------------------------------------------------------------------------ */
/* Pixels                                                                   */
/* ------------------------------------------------------------------------ */

function preparePixels(bitmap: RgbaBitmap, o: Resolved): Pixels {
  const { width, height, data } = bitmap;
  const { x0, y0, x1, y1 } = o.region;
  const size = width * height;
  const ink = new Uint8Array(size);
  const faint = new Uint8Array(size);
  const r = new Uint8Array(size);
  const g = new Uint8Array(size);
  const b = new Uint8Array(size);

  // Dominant background color from a sparse histogram of 5-bit channels.
  // A fully transparent mode means the chart draws on a transparent layer.
  const histogram = new Map<number, number>();
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 40_000)));
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * width + x) * 4;
      const key = data[i + 3] < o.minAlpha
        ? -1
        : ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      histogram.set(key, (histogram.get(key) ?? 0) + 1);
    }
  }
  let modeKey = -1;
  let modeCount = -1;
  for (const [key, count] of histogram) {
    if (count > modeCount) {
      modeKey = key;
      modeCount = count;
    }
  }
  const transparent = modeKey === -1;
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  if (!transparent) {
    // Refine the bin to its mean color for an accurate distance baseline.
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let n = 0;
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        const i = (y * width + x) * 4;
        if (data[i + 3] < o.minAlpha) continue;
        const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
        if (key !== modeKey) continue;
        sumR += data[i];
        sumG += data[i + 1];
        sumB += data[i + 2];
        n += 1;
      }
    }
    bgR = sumR / Math.max(1, n);
    bgG = sumG / Math.max(1, n);
    bgB = sumB / Math.max(1, n);
  }

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const p = y * width + x;
      const i = p * 4;
      const alpha = data[i + 3];
      if (alpha < 8) continue;
      let pr = data[i];
      let pg = data[i + 1];
      let pb = data[i + 2];
      if (!transparent && alpha < 255) {
        const a = alpha / 255;
        pr = pr * a + bgR * (1 - a);
        pg = pg * a + bgG * (1 - a);
        pb = pb * a + bgB * (1 - a);
      }
      r[p] = pr;
      g[p] = pg;
      b[p] = pb;
      if (transparent) {
        if (alpha >= 16) faint[p] = 1;
        if (alpha >= o.minAlpha) ink[p] = 1;
      } else {
        const dr = pr - bgR;
        const dg = pg - bgG;
        const db = pb - bgB;
        const distanceSq = dr * dr + dg * dg + db * db;
        if (distanceSq > 64) faint[p] = 1;
        if (distanceSq > o.inkThresholdSq) ink[p] = 1;
      }
    }
  }
  const pixels: Pixels = { width, ink, faint, r, g, b, gridColumns: new Uint8Array(width) };
  pixels.gridColumns = findGridColumns(pixels, o);
  return pixels;
}

/**
 * Vertical gridlines and crosshairs pass behind candles and volume bars. A
 * thin neutral column inked over most of the region height is such a line;
 * its segments must never count as wicks.
 */
function findGridColumns(px: Pixels, o: Resolved): Uint8Array {
  const { x0, y0, x1, y1 } = o.region;
  const coverage = new Float32Array(px.width);
  // Measure against rows that hold any ink, so a partially redrawn chart
  // (an empty pane above a volume pane) still reveals its gridlines.
  let height = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (px.faint[y * px.width + x]) {
        height += 1;
        break;
      }
    }
  }
  if (height === 0) return new Uint8Array(px.width);
  for (let x = x0; x < x1; x += 1) {
    let count = 0;
    for (let y = y0; y < y1; y += 1) {
      const p = y * px.width + x;
      if (px.faint[p] && !isChromatic(px.r[p], px.g[p], px.b[p], o)) count += 1;
    }
    coverage[x] = count / height;
  }
  const columns = new Uint8Array(px.width);
  const side = Math.max(2, Math.round(2 * o.dpr));
  for (let x = x0; x < x1; x += 1) {
    if (coverage[x] < 0.55) continue;
    const left = x - side >= x0 ? coverage[x - side] : 0;
    const right = x + side < x1 ? coverage[x + side] : 0;
    if (left < 0.3 && right < 0.3) columns[x] = 1;
  }
  return columns;
}

/* ------------------------------------------------------------------------ */
/* Runs and bars                                                            */
/* ------------------------------------------------------------------------ */

function buildRuns(px: Pixels, o: Resolved): Runs {
  const { x0: rx0, y0: ry0, x1: rx1, y1: ry1 } = o.region;
  const rows = ry1;
  const rowStart = new Int32Array(rows + 2);
  const x0List: number[] = [];
  const x1List: number[] = [];
  const rList: number[] = [];
  const gList: number[] = [];
  const bList: number[] = [];
  const width = px.width;

  for (let y = 0; y <= rows; y += 1) {
    rowStart[y] = x0List.length;
    if (y < ry0 || y >= ry1) continue;
    let start = -1;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let n = 0;
    const close = (end: number) => {
      x0List.push(start);
      x1List.push(end);
      rList.push(Math.round(sr / n));
      gList.push(Math.round(sg / n));
      bList.push(Math.round(sb / n));
      start = -1;
    };
    for (let x = rx0; x < rx1; x += 1) {
      const p = y * width + x;
      if (!px.ink[p]) {
        if (start >= 0) close(x);
        continue;
      }
      const pr = px.r[p];
      const pg = px.g[p];
      const pb = px.b[p];
      if (start >= 0) {
        const dr = pr - sr / n;
        const dg = pg - sg / n;
        const db = pb - sb / n;
        if (dr * dr + dg * dg + db * db <= o.colorTolSq) {
          sr += pr;
          sg += pg;
          sb += pb;
          n += 1;
          continue;
        }
        close(x);
      }
      start = x;
      sr = pr;
      sg = pg;
      sb = pb;
      n = 1;
    }
    if (start >= 0) close(rx1);
  }
  rowStart[rows + 1] = x0List.length;
  return {
    rowStart,
    x0: Int32Array.from(x0List),
    x1: Int32Array.from(x1List),
    r: Uint8Array.from(rList),
    g: Uint8Array.from(gList),
    b: Uint8Array.from(bList),
  };
}

function buildBars(runs: Runs, o: Resolved): Bar[] {
  const { y0, y1 } = o.region;
  const finished: Bar[] = [];
  let open: Bar[] = [];
  const edgeTolerance = Math.max(1, Math.round(0.5 * o.dpr));

  for (let y = y0; y < y1; y += 1) {
    const stillOpen: Bar[] = [];
    for (const bar of open) {
      if (y - bar.lastY > o.maxRowGap + 1) finished.push(bar);
      else stillOpen.push(bar);
    }
    open = stillOpen;

    for (let i = runs.rowStart[y]; i < runs.rowStart[y + 1]; i += 1) {
      const rx0 = runs.x0[i];
      const rx1 = runs.x1[i];
      const width = rx1 - rx0;
      if (width < o.minBodyWidth || width > o.maxBodyWidth) continue;
      const rr = runs.r[i];
      const rg = runs.g[i];
      const rb = runs.b[i];

      let match: Bar | null = null;
      for (const bar of open) {
        if (bar.lastY === y) continue;
        if (
          Math.abs(bar.refX0 - rx0) > edgeTolerance
          || Math.abs(bar.refX1 - rx1) > edgeTolerance
        ) continue;
        const dr = rr - bar.r / bar.n;
        const dg = rg - bar.g / bar.n;
        const db = rb - bar.b / bar.n;
        if (dr * dr + dg * dg + db * db > o.colorTolSq) continue;
        match = bar;
        break;
      }
      if (match) {
        match.x0s.push(rx0);
        match.x1s.push(rx1);
        match.lastY = y;
        match.r += rr;
        match.g += rg;
        match.b += rb;
        match.n += 1;
      } else {
        open.push({
          x0s: [rx0],
          x1s: [rx1],
          y0: y,
          lastY: y,
          r: rr,
          g: rg,
          b: rb,
          n: 1,
          refX0: rx0,
          refX1: rx1,
        });
      }
    }
  }
  finished.push(...open);
  return finished;
}

function barToCandidate(bar: Bar, o: Resolved): Candidate | null {
  const x0 = mode(bar.x0s);
  const x1 = mode(bar.x1s);
  const w = x1 - x0;
  if (w < o.minBodyWidth || w > o.maxBodyWidth) return null;
  const h = bar.lastY + 1 - bar.y0;
  // Bridged interruptions must not dominate a body.
  if (bar.n < Math.max(1, h * 0.5)) return null;
  const r = bar.r / bar.n;
  const g = bar.g / bar.n;
  const b = bar.b / bar.n;
  return {
    x: x0,
    y: bar.y0,
    w,
    h,
    cx: x0 + w / 2,
    r,
    g,
    b,
    chromatic: isChromatic(r, g, b, o),
    wickUp: 0,
    wickDown: 0,
    capped: false,
    histogram: false,
    strong: false,
    quality: 0,
  };
}

/**
 * Re-joins a body that overlay lines split into stacked bars. Small gaps are
 * always bridged. Larger gaps are bridged only when the rows between the
 * pieces are covered by other ink, which is what a crossing line leaves.
 */
function mergeSplitBodies(candidates: Candidate[], px: Pixels, o: Resolved): Candidate[] {
  candidates.sort((a, b) => a.x - b.x || a.y - b.y);
  const smallGap = Math.round(6 * o.dpr);
  const coveredGap = Math.round(18 * o.dpr);
  const removed = new Set<Candidate>();
  const gapCovered = (x0: number, w: number, y0: number, y1: number): boolean => {
    let covered = 0;
    for (let y = y0; y < y1; y += 1) {
      let ink = 0;
      for (let x = x0; x < x0 + w; x += 1) ink += px.ink[y * px.width + x];
      if (ink >= w * 0.6) covered += 1;
    }
    return covered >= (y1 - y0) * 0.8;
  };
  for (let i = 0; i < candidates.length; i += 1) {
    const a = candidates[i];
    if (removed.has(a)) continue;
    let merged = true;
    while (merged) {
      merged = false;
      for (let j = i + 1; j < candidates.length; j += 1) {
        const b = candidates[j];
        if (b.x - a.x > 1) break;
        if (removed.has(b) || Math.abs(b.w - a.w) > 1) continue;
        const top = a.y <= b.y ? a : b;
        const bottom = top === a ? b : a;
        const gap = bottom.y - (top.y + top.h);
        if (gap < 0 || gap > coveredGap) continue;
        if (colorDistanceSq(a, b) > o.colorTolSq) continue;
        if (gap > smallGap && !gapCovered(Math.max(a.x, b.x), Math.min(a.w, b.w), top.y + top.h, bottom.y)) continue;
        const y1 = Math.max(a.y + a.h, b.y + b.h);
        a.y = Math.min(a.y, b.y);
        a.h = y1 - a.y;
        removed.add(b);
        merged = true;
      }
    }
  }
  return candidates.filter((c) => !removed.has(c));
}

/**
 * A sloped line rasterizes into a staircase of short bars: each step touches
 * the next one vertically, in the same color and a similar width, shifted
 * sideways. Real bodies never have such diagonal same-colored neighbors.
 * Staircases of three or more short steps are removed.
 */
function removeLineFragments(candidates: Candidate[], o: Resolved): Candidate[] {
  const maxStepHeight = Math.max(4, Math.round(6 * o.dpr));
  const short = candidates.filter((c) => c.h <= maxStepHeight);
  const byTop = new Map<number, Candidate[]>();
  for (const c of short) {
    const list = byTop.get(c.y);
    if (list) list.push(c);
    else byTop.set(c.y, [c]);
  }
  const parent = new Map<Candidate, Candidate>();
  const find = (c: Candidate): Candidate => {
    let root = c;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(c, root);
    return root;
  };
  for (const c of short) parent.set(c, c);
  for (const c of short) {
    const bottom = c.y + c.h;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (const d of byTop.get(bottom + dy) ?? []) {
        if (d === c) continue;
        if (Math.min(c.w, d.w) < Math.max(c.w, d.w) * 0.6) continue;
        // Pixels must actually touch (8-connected). Neighboring candles always
        // keep at least one background column between them.
        if (d.x > c.x + c.w || d.x + d.w < c.x) continue;
        if (d.x === c.x && d.w === c.w) continue;
        if (colorDistanceSq(c, d) > o.colorTolSq) continue;
        parent.set(find(c), find(d));
      }
    }
  }
  const sizes = new Map<Candidate, number>();
  for (const c of short) sizes.set(find(c), (sizes.get(find(c)) ?? 0) + 1);
  return candidates.filter((c) => c.h > maxStepHeight || (sizes.get(find(c)) ?? 1) < 3);
}

/* ------------------------------------------------------------------------ */
/* Wicks, caps and histograms                                               */
/* ------------------------------------------------------------------------ */

function findRun(runs: Runs, y: number, x: number): number {
  if (y < 0 || y + 1 >= runs.rowStart.length) return -1;
  let lo = runs.rowStart[y];
  let hi = runs.rowStart[y + 1] - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (runs.x1[mid] <= x) lo = mid + 1;
    else if (runs.x0[mid] > x) hi = mid - 1;
    else return mid;
  }
  return -1;
}

/**
 * Length in rows of the thin centered stroke above (`dir = -1`) or below a
 * body. Any ink color qualifies, since some themes draw neutral wicks. A real
 * wick is perfectly vertical and clearly narrower than its body. A sloped
 * overlay line drifts sideways from row to row and is rejected.
 * Interruptions as tall as a crossing line are tolerated.
 */
function measureWick(
  c: Candidate,
  dir: -1 | 1,
  runs: Runs,
  px: Pixels,
  o: Resolved,
): number {
  const { y0, y1 } = o.region;
  const onGridColumn = (rx0: number, rx1: number): boolean => {
    for (let x = rx0; x < rx1; x += 1) if (px.gridColumns[x]) return true;
    return false;
  };
  const maxWidth = Math.max(1, Math.min(o.wickMaxWidth, c.w - Math.max(2, Math.round(o.dpr))));
  if (c.w < 3) return 0;
  const center = c.x + c.w / 2;
  const reach = Math.max(1, Math.round(0.5 * o.dpr));
  const centerTolerance = Math.max(1, c.w * 0.25 + 0.5);
  const allowedMiss = Math.max(2, Math.round(2 * o.dpr));
  let length = 0;
  let misses = 0;
  let distance = 0;
  let firstX0 = -1;
  let firstX1 = -1;
  for (
    let y = dir < 0 ? c.y - 1 : c.y + c.h;
    y >= y0 && y < y1 && distance < o.maxWickLength;
    y += dir
  ) {
    distance += 1;
    let hit = false;
    for (let dx = -reach; dx <= reach && !hit; dx += 1) {
      const x = Math.floor(center + dx - (c.w % 2 === 0 ? 0.5 : 0));
      const run = findRun(runs, y, x);
      if (run < 0) continue;
      const rx0 = runs.x0[run];
      const rx1 = runs.x1[run];
      if (rx1 - rx0 > maxWidth) continue;
      if (Math.abs((rx0 + rx1) / 2 - center) > centerTolerance) continue;
      if (onGridColumn(rx0, rx1)) continue;
      if (firstX0 < 0) {
        firstX0 = rx0;
        firstX1 = rx1;
      } else if (Math.abs(rx0 - firstX0) > 1 || Math.abs(rx1 - firstX1) > 1) {
        continue;
      }
      hit = true;
    }
    if (hit) {
      length = distance;
      misses = 0;
    } else {
      misses += 1;
      if (misses > allowedMiss) break;
    }
  }
  // A stroke that runs to the edge of the plot is a vertical gridline or
  // crosshair passing behind the body, not a wick.
  const edgeY = dir < 0 ? c.y - length : c.y + c.h - 1 + length;
  const edgeMargin = Math.max(2, Math.round(2 * o.dpr));
  if (length > 0 && (edgeY - y0 < edgeMargin || y1 - 1 - edgeY < edgeMargin)) return 0;
  return length;
}

/**
 * A body-shaped fragment directly bordered by wider same-colored rows belongs
 * to a larger shape, such as a price badge split by its text. Real candles are
 * bordered only by their wick or background. A full-width current-price line
 * is thin and does not count.
 */
function isCapped(c: Candidate, runs: Runs, o: Resolved): boolean {
  const band = Math.max(3, Math.round(3 * o.dpr));
  const required = Math.max(2, Math.round(2 * o.dpr));
  const regionWidth = o.region.x1 - o.region.x0;
  const margin = Math.max(2, Math.round(o.dpr * 1.5));
  // Returns [rows extending past both sides, rows extending past either side].
  const countWideRows = (startY: number, dir: -1 | 1): [number, number] => {
    let both = 0;
    let either = 0;
    for (let k = 0; k < band; k += 1) {
      const y = startY + dir * k;
      if (y < o.region.y0 || y >= o.region.y1) break;
      const run = findRun(runs, y, Math.floor(c.cx));
      if (run < 0) continue;
      const rx0 = runs.x0[run];
      const rx1 = runs.x1[run];
      if (rx1 - rx0 >= regionWidth * 0.5) continue;
      if (rx0 > c.x + 1 || rx1 < c.x + c.w - 1) continue;
      const dr = runs.r[run] - c.r;
      const dg = runs.g[run] - c.g;
      const db = runs.b[run] - c.b;
      if (dr * dr + dg * dg + db * db > o.colorTolSq) continue;
      const pastLeft = rx0 <= c.x - margin;
      const pastRight = rx1 >= c.x + c.w + margin;
      if (pastLeft && pastRight) both += 1;
      if (pastLeft || pastRight) either += 1;
    }
    return [both, either];
  };
  const [aboveBoth, aboveEither] = countWideRows(c.y - 1, -1);
  const [belowBoth, belowEither] = countWideRows(c.y + c.h, 1);
  // Enclosed above and below: a fragment inside a filled label.
  if (aboveEither >= required && belowEither >= required) return true;
  return aboveBoth >= required || belowBoth >= required;
}

/**
 * A short wickless segment that repeats at a fixed period along its row, in
 * the same color and length, is one dash of a dashed horizontal line (often
 * the current-price line). It is not a doji.
 */
function isDashSegment(c: Candidate, runs: Runs, o: Resolved): boolean {
  if (c.h > Math.max(2, Math.round(2 * o.dpr))) return false;
  if (c.wickUp + c.wickDown >= 2 * o.dpr) return false;
  const y = c.y + Math.floor(c.h / 2);
  const reach = Math.max(80 * o.dpr, c.w * 12);
  const lengthTolerance = Math.max(1, Math.round(o.dpr));
  const starts: number[] = [];
  for (let i = runs.rowStart[y]; i < runs.rowStart[y + 1]; i += 1) {
    const rx0 = runs.x0[i];
    if (rx0 < c.x - reach || rx0 > c.x + reach) continue;
    if (Math.abs(runs.x1[i] - rx0 - c.w) > lengthTolerance) continue;
    const dr = runs.r[i] - c.r;
    const dg = runs.g[i] - c.g;
    const db = runs.b[i] - c.b;
    if (dr * dr + dg * dg + db * db > o.colorTolSq) continue;
    starts.push(rx0);
  }
  if (starts.length < 3) return false;
  starts.sort((a, b) => a - b);
  const self = starts.findIndex((x) => Math.abs(x - c.x) <= 1);
  if (self < 0) return false;
  // Require regular spacing on the segments adjacent to this candidate.
  const gaps: number[] = [];
  for (let i = Math.max(1, self - 2); i <= Math.min(starts.length - 1, self + 2); i += 1) {
    gaps.push(starts[i] - starts[i - 1]);
  }
  if (gaps.length < 2) return false;
  const period = median(gaps);
  const regular = gaps.filter((gap) => Math.abs(gap - period) <= lengthTolerance + 1).length;
  return regular >= 2 && regular >= gaps.length - 1;
}

/**
 * Labels drawn in the candle colors (high/low markers, last-price notes)
 * rasterize into glyph strokes that share one top row and one height and sit
 * a few pixels apart. Four or more such strokes in a tight row are text.
 * Candles practically never share both their top and their height across
 * neighbors, and flat-market dojis are too short to qualify.
 */
function markTextLines(candidates: Candidate[], o: Resolved): void {
  const minTextHeight = Math.round(4 * o.dpr);
  const maxTextHeight = Math.round(20 * o.dpr);
  const bands = new Map<string, Candidate[]>();
  for (const c of candidates) {
    if (c.h < minTextHeight || c.h > maxTextHeight || c.w > c.h * 1.5) continue;
    const key = `${c.y}:${c.h}`;
    const band = bands.get(key);
    if (band) band.push(c);
    else bands.set(key, [c]);
  }
  for (const band of bands.values()) {
    if (band.length < 4) continue;
    band.sort((a, b) => a.x - b.x);
    let start = 0;
    for (let i = 1; i <= band.length; i += 1) {
      const gap = i < band.length ? band[i].x - (band[i - 1].x + band[i - 1].w) : Number.POSITIVE_INFINITY;
      if (gap <= Math.max(band[i - 1].h, 6 * o.dpr)) continue;
      if (i - start >= 4) for (let k = start; k < i; k += 1) band[k].capped = true;
      start = i;
    }
  }
}

/**
 * Charts that paint their price axis into the same bitmap stop their
 * horizontal gridlines at the plot's right edge. When several distinct neutral
 * gridlines end at one shared x well before the bitmap edge, everything to its
 * right is axis (labels and price badges), not candles.
 */
function inferPlotRightEdge(px: Pixels, o: Resolved): number {
  const { x0, y0, x1, y1 } = o.region;
  const regionWidth = x1 - x0;
  const minLength = Math.max(24, regionWidth * 0.15);
  const ends: Array<{ end: number; y: number }> = [];
  for (let y = y0; y < y1; y += 1) {
    let start = -1;
    let neutral = 0;
    for (let x = x0; x <= x1; x += 1) {
      const p = y * px.width + x;
      if (x < x1 && px.faint[p]) {
        if (start < 0) {
          start = x;
          neutral = 0;
        }
        if (!isChromatic(px.r[p], px.g[p], px.b[p], o)) neutral += 1;
        continue;
      }
      if (start >= 0) {
        const length = x - start;
        if (length >= minLength && neutral >= length * 0.6) ends.push({ end: x, y });
        start = -1;
      }
    }
  }
  if (ends.length < 3) return x1;
  const tolerance = Math.max(2, Math.round(o.dpr * 2));
  let bestEnd = x1;
  let bestLines = 0;
  const byEnd = [...ends].sort((a, b) => a.end - b.end);
  for (let i = 0; i < byEnd.length; i += 1) {
    const anchor = byEnd[i].end;
    const rows: number[] = [];
    let groupEnd = anchor;
    for (let j = i; j < byEnd.length && byEnd[j].end - anchor <= tolerance; j += 1) {
      rows.push(byEnd[j].y);
      groupEnd = Math.max(groupEnd, byEnd[j].end);
    }
    // Count distinct lines: rows more than a few pixels apart.
    rows.sort((a, b) => a - b);
    let lines = 0;
    let lastRow = Number.NEGATIVE_INFINITY;
    for (const row of rows) {
      if (row - lastRow > 3 * o.dpr) lines += 1;
      lastRow = row;
    }
    if (lines > bestLines || (lines === bestLines && groupEnd > bestEnd)) {
      bestLines = lines;
      bestEnd = groupEnd;
    }
  }
  const margin = Math.max(12 * o.dpr, regionWidth * 0.03);
  if (bestLines < 3 || bestEnd > x1 - margin) return x1;
  return bestEnd;
}

/**
 * Many charts separate the plot from an in-bitmap price axis with a vertical
 * border line, even when gridlines continue into the axis. The rightmost
 * full-height thin line whose right side holds only stacked text rows (price
 * labels) and no wick-bearing body is that border.
 */
function inferAxisBorder(px: Pixels, candidates: readonly Candidate[], o: Resolved): number {
  const { x0, y0, x1, y1 } = o.region;
  const regionWidth = x1 - x0;
  const minAxisWidth = Math.round(28 * o.dpr);
  const minWick = 2 * o.dpr;
  for (let x = x1 - minAxisWidth; x > x0 + regionWidth * 0.5; x -= 1) {
    if (!px.gridColumns[x]) continue;
    // A real series right of this line means it is a time gridline.
    const hasCandle = candidates.some((c) => (
      c.x > x && c.chromatic && Math.max(c.wickUp, c.wickDown) >= minWick
    ));
    if (hasCandle) return x1;
    // Count text-like row clusters (price labels) right of the line.
    let clusters = 0;
    let runStart = -1;
    const textMin = Math.round(4 * o.dpr);
    const textMax = Math.round(18 * o.dpr);
    for (let y = y0; y <= y1; y += 1) {
      let inked = false;
      if (y < y1) {
        for (let xx = x + 2; xx < x1 && !inked; xx += 1) {
          const p = y * px.width + xx;
          if (px.ink[p] && !px.gridColumns[xx]) inked = true;
        }
      }
      if (inked && runStart < 0) runStart = y;
      if (!inked && runStart >= 0) {
        const height = y - runStart;
        if (height >= textMin && height <= textMax) clusters += 1;
        runStart = -1;
      }
    }
    return clusters >= 3 ? x : x1;
  }
  return x1;
}

/**
 * Volume and oscillator histograms are rows of wickless bars sharing one
 * baseline (bottom edge, or top edge for negative bars). Price bodies do not.
 */
function markHistograms(candidates: Candidate[], o: Resolved): void {
  const tolerance = Math.max(1, Math.round(o.dpr));
  const minWick = Math.max(2, Math.round(2 * o.dpr));
  const minTall = Math.max(2, Math.round(2 * o.dpr));
  const tall = candidates.filter((c) => c.h >= minTall);
  const wickless = (c: Candidate) => c.wickUp + c.wickDown < minWick;
  for (const edge of ["bottom", "top"] as const) {
    const key = (c: Candidate) => (edge === "bottom" ? c.y + c.h : c.y);
    const sorted = [...tall].sort((a, b) => key(a) - key(b));
    let start = 0;
    while (start < sorted.length) {
      let end = start + 1;
      while (end < sorted.length && key(sorted[end]) - key(sorted[start]) <= tolerance) end += 1;
      const group = sorted.slice(start, end);
      start = end;
      if (group.length < 4) continue;

      // Histogram bars share a width, mostly lack wicks, vary in height and
      // span a wide stretch of the time axis.
      const width = median(group.map((c) => c.w));
      const members = group.filter((c) => Math.abs(c.w - width) <= Math.max(1, o.dpr));
      if (members.length < 4) continue;
      if (members.filter(wickless).length < members.length * 0.8) continue;
      let minH = Number.POSITIVE_INFINITY;
      let maxH = 0;
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      for (const c of members) {
        minH = Math.min(minH, c.h);
        maxH = Math.max(maxH, c.h);
        minX = Math.min(minX, c.cx);
        maxX = Math.max(maxX, c.cx);
      }
      if (members.length < 5) continue;
      if (maxH - minH < 4 * o.dpr) continue;
      if (maxX - minX < width * 8) continue;
      if (!isRegularlySpaced(members.map((c) => c.cx).sort((a, b) => a - b), width)) continue;

      const baseline = median(members.map(key));
      const margin = width * 3;
      // A pronounced histogram (tall bars of widely varying height, like a
      // volume pane) is unmistakable. Its bars stay excluded even when an
      // overlay line (volume MA) lends them a stroke on the far side, and
      // the one-row antialiased band along its baseline goes with them.
      const pronounced = maxH >= Math.max(12 * o.dpr, minH * 3);
      const inward = edge === "bottom" ? 1 : -1;
      for (const c of candidates) {
        if (c.cx < minX - margin || c.cx > maxX + margin) continue;
        const thin = c.h <= Math.max(2, Math.round(2 * o.dpr));
        if (pronounced && thin && Math.abs((edge === "bottom" ? c.y : c.y + c.h) - baseline) <= tolerance + 1) {
          c.histogram = true;
          continue;
        }
        if (Math.abs(key(c) - baseline) > tolerance) continue;
        if (c.h < minTall || Math.abs(c.w - width) > Math.max(1, o.dpr)) continue;
        const beyondBaseline = inward > 0 ? c.wickDown : c.wickUp;
        if (wickless(c) || (pronounced && beyondBaseline < minWick)) c.histogram = true;
      }
    }
  }

  // Rows split off a histogram bar (an antialiased edge, or the stretch an
  // overlay line recolors) touch it with the same x-extent. They belong to
  // the bar, not to the price series.
  const bars = candidates.filter((c) => c.histogram);
  if (bars.length === 0) return;
  const touchGap = Math.max(1, Math.round(o.dpr));
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of candidates) {
      if (c.histogram) continue;
      for (const bar of bars) {
        const overlap = Math.min(c.x + c.w, bar.x + bar.w) - Math.max(c.x, bar.x);
        if (overlap < Math.min(c.w, bar.w) * 0.6) continue;
        const gap = Math.max(bar.y - (c.y + c.h), c.y - (bar.y + bar.h));
        if (gap > touchGap) continue;
        c.histogram = true;
        bars.push(c);
        changed = true;
        break;
      }
    }
  }
}

/** True when most gaps between sorted centers are multiples of one pitch. */
function isRegularlySpaced(centers: readonly number[], width: number): boolean {
  const pitch = estimatePitch(centers, width, 1);
  if (pitch <= 0) return false;
  let fit = 0;
  let total = 0;
  for (let i = 1; i < centers.length; i += 1) {
    const gap = centers[i] - centers[i - 1];
    const k = Math.round(gap / pitch);
    total += 1;
    if (k >= 1 && k <= 4 && Math.abs(gap - k * pitch) <= Math.max(1, pitch * 0.2)) fit += 1;
  }
  return total > 0 && fit / total >= 0.7;
}

/* ------------------------------------------------------------------------ */
/* Scoring and series                                                       */
/* ------------------------------------------------------------------------ */

function scoreCandidate(c: Candidate, o: Resolved): void {
  const wick = c.wickUp + c.wickDown;
  const wickScore = clamp(wick / (3 * o.dpr), 0, 1);
  const heightScore = clamp(c.h / (3 * o.dpr), 0, 1);
  const longestWick = Math.max(c.wickUp, c.wickDown);
  const hasWick = longestWick >= 2 * o.dpr || wick >= 3 * o.dpr;
  c.strong = hasWick || (c.chromatic && c.h >= 3 * o.dpr);
  c.quality = 0.3 + 0.35 * wickScore + 0.2 * heightScore + (c.chromatic ? 0.15 : 0);
  if (o.tracked && Math.abs(c.cx - (o.tracked.x + o.tracked.width / 2)) <= Math.max(1.5, c.w / 2)) {
    c.quality += 0.1;
  }
}

function dominantWidth(candidates: readonly Candidate[], o: Resolved): number {
  const weights = new Map<number, number>();
  for (const c of candidates) {
    if (!c.strong) continue;
    // Weight by body size as well as evidence. Text strokes and line
    // fragments can outnumber the candles on a zoomed-in chart, but they are
    // far smaller than real bodies.
    const evidence = 1 + clamp((c.wickUp + c.wickDown) / (3 * o.dpr), 0, 2);
    const size = clamp(Math.sqrt(c.w * c.h) / o.dpr, 1, 24);
    const weight = evidence * size;
    weights.set(c.w, (weights.get(c.w) ?? 0) + weight);
  }
  // Pool neighbors so an antialiased ±1 width variation reinforces the mode.
  let bestWidth = 0;
  let bestWeight = 0;
  for (const [width, weight] of weights) {
    const pooled = weight
      + 0.5 * ((weights.get(width - 1) ?? 0) + (weights.get(width + 1) ?? 0));
    if (pooled > bestWeight || (pooled === bestWeight && width > bestWidth)) {
      bestWidth = width;
      bestWeight = pooled;
    }
  }
  return bestWidth;
}

/**
 * Estimates the horizontal candle pitch from gaps between strong bodies.
 * The largest pitch that explains nearly as many gaps as the best one wins,
 * which rejects harmonics (p/2, p/3) that trivially fit every gap.
 */
function estimatePitch(centers: readonly number[], width: number, dpr: number): number {
  if (centers.length < 2) return 0;
  const gaps: number[] = [];
  for (let i = 1; i < centers.length; i += 1) {
    const gap = centers[i] - centers[i - 1];
    if (gap > width * 0.75) gaps.push(gap);
  }
  if (gaps.length === 0) return 0;
  // Chart libraries scale the body width with the bar spacing, so a pitch far
  // larger than the body is never a real candle cadence.
  const minimumPitch = Math.max(width + 0.5, 2);
  const maximumPitch = Math.max(width * 4, width + 16 * dpr);
  const options = new Set<number>();
  for (const gap of gaps) {
    for (let k = 1; k <= 6; k += 1) {
      const p = gap / k;
      if (p >= minimumPitch && p <= maximumPitch) options.add(Math.round(p * 20) / 20);
    }
  }
  const scored: Array<{ p: number; score: number }> = [];
  for (const p of options) {
    let score = 0;
    for (const gap of gaps) {
      const k = Math.round(gap / p);
      if (k < 1 || k > 8) continue;
      const err = Math.abs(gap - k * p);
      const tolerance = Math.max(0.75, p * 0.18);
      if (err <= tolerance) score += (1 - err / tolerance) / Math.sqrt(k);
    }
    scored.push({ p, score });
  }
  let best = 0;
  for (const s of scored) best = Math.max(best, s.score);
  if (best <= 0) return 0;
  let pitch = 0;
  for (const s of scored) if (s.score >= best * 0.9 && s.p > pitch) pitch = s.p;

  // Least-squares refinement over inlier gaps.
  let num = 0;
  let den = 0;
  for (const gap of gaps) {
    const k = Math.round(gap / pitch);
    if (k < 1 || k > 8) continue;
    if (Math.abs(gap - k * pitch) > Math.max(0.75, pitch * 0.18)) continue;
    num += gap * k;
    den += k * k;
  }
  return den > 0 ? num / den : pitch;
}

function verticalExtent(c: Candidate): [number, number] {
  return [c.y - c.wickUp, c.y + c.h + c.wickDown];
}

function selectLatest(
  candidates: Candidate[],
  px: Pixels,
  runs: Runs,
  plotRight: number,
  o: Resolved,
): CanvasCandleDetection | null {
  const width = dominantWidth(candidates, o);
  if (width <= 0) return null;
  const widthTolerance = Math.max(1, Math.round(width * 0.25), Math.round(o.dpr));
  const matching = candidates.filter((c) => Math.abs(c.w - width) <= widthTolerance);
  if (matching.length === 0) return null;

  matching.sort((a, b) => a.cx - b.cx);
  let pitch = estimatePitch(matching.filter((c) => c.strong).map((c) => c.cx), width, o.dpr);
  if (pitch <= 0) pitch = estimatePitch(matching.map((c) => c.cx), width, o.dpr);

  const regionHeight = o.region.y1 - o.region.y0;
  if (pitch <= 0) {
    return loneCandidate(matching, o, width);
  }

  const gridTolerance = Math.max(0.75 * o.dpr, 1, pitch * 0.2);
  const strictGridTolerance = Math.max(1, pitch * 0.15);
  // Gaps and breakouts can move price far between candles, but a much larger
  // jump usually leaves the price pane (for example into a volume pane).
  const maxJump = Math.max(12 * o.dpr, regionHeight * 0.35);
  const weakJump = Math.max(3 * o.dpr, width * 2);
  const maxSkip = 6;

  // Every width-matching body is a node. Several nodes may share one time
  // slot (a body and an overlay fragment beside it); they compete through
  // their chain scores instead of a premature one-per-slot choice.
  const nodes: Slot[] = matching.map((c) => ({
    c,
    best: c.quality,
    len: 1,
    strongCount: c.strong ? 1 : 0,
    chromaticCount: c.chromatic ? 1 : 0,
    prev: -1,
    step: 0,
  }));
  for (let i = 0; i < nodes.length; i += 1) {
    const ci = nodes[i].c;
    const [ti, bi] = verticalExtent(ci);
    for (let j = i - 1; j >= 0; j -= 1) {
      const cj = nodes[j].c;
      const distance = ci.cx - cj.cx;
      if (distance > pitch * (maxSkip + 0.5)) break;
      const k = Math.round(distance / pitch);
      if (k < 1) continue;
      const err = Math.abs(distance - k * pitch);
      const weak = !ci.strong || !cj.strong;
      if (err > (weak ? strictGridTolerance : gridTolerance)) continue;
      if (weak && k > 2) continue;
      const [tj, bj] = verticalExtent(cj);
      const gap = Math.max(0, ti - bj, tj - bi);
      if (gap > (weak ? weakJump : maxJump)) continue;
      const score = nodes[j].best
        + ci.quality
        - 0.12 * (k - 1)
        - 0.5 * (err / pitch)
        - 0.5 * (gap / Math.max(1, regionHeight));
      if (score > nodes[i].best) {
        nodes[i].best = score;
        nodes[i].len = nodes[j].len + 1;
        nodes[i].strongCount = nodes[j].strongCount + (ci.strong ? 1 : 0);
        nodes[i].chromaticCount = nodes[j].chromaticCount + (ci.chromatic ? 1 : 0);
        nodes[i].prev = j;
        nodes[i].step = k;
      }
    }
  }

  let maxLen = 0;
  for (const node of nodes) maxLen = Math.max(maxLen, node.len);
  const requiredLen = Math.min(MIN_CHAIN_LENGTH, maxLen);
  const requiredStrong = Math.min(2, Math.max(1, requiredLen - 1));
  const histogramEdgeTolerance = Math.max(1, Math.round(o.dpr));
  const isHistogramChain = (i: number): boolean => {
    const members: Candidate[] = [];
    for (let k = i; k >= 0 && members.length < 8; k = nodes[k].prev) members.push(nodes[k].c);
    if (members.length < 4) return false;
    let minH = Number.POSITIVE_INFINITY;
    let maxH = 0;
    for (const c of members) {
      minH = Math.min(minH, c.h);
      maxH = Math.max(maxH, c.h);
    }
    if (maxH - minH < 3 * o.dpr) return false;
    const spread = (edge: (c: Candidate) => number): number => {
      let lo = Number.POSITIVE_INFINITY;
      let hi = Number.NEGATIVE_INFINITY;
      for (const c of members) {
        lo = Math.min(lo, edge(c));
        hi = Math.max(hi, edge(c));
      }
      return hi - lo;
    };
    const minWick = Math.max(2, Math.round(2 * o.dpr));
    const bareBeyond = (side: (c: Candidate) => number) =>
      members.filter((c) => side(c) < minWick).length >= members.length * 0.75;
    return (spread((c) => c.y + c.h) <= histogramEdgeTolerance && bareBeyond((c) => c.wickDown))
      || (spread((c) => c.y) <= histogramEdgeTolerance && bareBeyond((c) => c.wickUp));
  };
  const eligible = (i: number): boolean => {
    const node = nodes[i];
    if (node.len < requiredLen || node.strongCount < requiredStrong) return false;
    if (node.len < 2 && !o.trusted) return false;
    // Candles are drawn in up/down colors. A mostly gray chain is usually
    // axis text; accept it only when it is long and well evidenced.
    if (
      node.chromaticCount < node.len * 0.5
      && (node.len < MONOCHROME_MIN_CHAIN || node.strongCount < node.len * 0.5)
    ) return false;
    // A chain whose recent members share one bottom (or top) edge while their
    // heights vary is a histogram such as volume, even if the per-bar
    // baseline test missed it. Price candles do not line up that way.
    if (isHistogramChain(i)) return false;
    // Weak bodies (wickless dojis) can extend a series by at most two slots;
    // they cannot form or carry the series by themselves.
    let trailingWeak = 0;
    for (let k = i; k >= 0 && !nodes[k].c.strong; k = nodes[k].prev) trailingWeak += 1;
    if (trailingWeak > 2) return false;
    // The newest candle is always drawn, so the final link may not jump far
    // past the series. Skips are tolerated only for undetected middle bars.
    return node.prev < 0 || node.step <= (node.c.strong ? 3 : 1);
  };

  // Walk time slots from the right. The first slot holding an eligible node
  // is the newest candle; inside it, the best-supported node wins.
  const slotTolerance = Math.max(1.5, pitch * 0.3);
  let i = nodes.length - 1;
  while (i >= 0) {
    const anchor = nodes[i].c.cx;
    let chosen = -1;
    let j = i;
    for (; j >= 0 && anchor - nodes[j].c.cx <= slotTolerance; j -= 1) {
      if (!eligible(j)) continue;
      if (
        chosen < 0
        || nodes[j].best > nodes[chosen].best + 1e-9
        || (Math.abs(nodes[j].best - nodes[chosen].best) <= 1e-9 && nodes[j].c.h > nodes[chosen].c.h)
      ) chosen = j;
    }
    if (chosen >= 0) {
      const detection = buildDetection(nodes, chosen, pitch, width, px, o);
      if (detection.confidence >= o.minConfidence) {
        const opening = probeOpeningCandle(nodes[chosen].c, pitch, width, px, runs, plotRight, o);
        return opening
          ? {
            ...detection,
            bodyRect: opening,
            confidence: detection.confidence * 0.95,
            seriesSupport: 1,
            wickEvidence: 0.5,
            seriesAnchorCount: detection.seriesAnchorCount + 1,
          }
          : detection;
      }
    }
    i = j;
  }
  return null;
}

function loneCandidate(
  candidates: readonly Candidate[],
  o: Resolved,
  width: number,
): CanvasCandleDetection | null {
  if (!o.trusted) return null;
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const c = candidates[i];
    if (!c.strong || !c.chromatic) continue;
    const wickEvidence = clamp((c.wickUp + c.wickDown) / (4 * o.dpr), 0, 1);
    const confidence = clamp(0.4 + 0.3 * wickEvidence + 0.1 * (c.w === width ? 1 : 0), 0, 1);
    if (confidence < o.minConfidence) continue;
    return {
      bodyRect: { x: c.x, y: c.y, width: c.w, height: c.h },
      color: { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b), a: 255 },
      direction: classifyDirection(c, candidates, o),
      confidence,
      seriesSupport: 0,
      wickEvidence,
      seriesAnchorCount: 0,
      priceSeriesConfidence: 0.3,
      pitch: 0,
      seriesSpan: 0,
    };
  }
  return null;
}

function buildDetection(
  slots: readonly Slot[],
  index: number,
  pitch: number,
  width: number,
  px: Pixels,
  o: Resolved,
): CanvasCandleDetection {
  const slot = slots[index];
  const c = slot.c;
  const body = restoreBodyWidth(c, width, px, o);
  let immediate = 0;
  for (let k = index, depth = 0; depth < 2 && slots[k].prev >= 0; depth += 1) {
    if (slots[k].step <= 2) immediate += 1;
    k = slots[k].prev;
  }
  const strongFraction = slot.strongCount / slot.len;
  const priceSeriesConfidence = clamp(
    0.2 + 0.1 * Math.min(slot.len, 6) + 0.2 * strongFraction,
    0,
    1,
  );
  const wickEvidence = clamp((c.wickUp + c.wickDown) / (4 * o.dpr), 0, 1);
  const confidence = clamp(
    0.35 + 0.4 * priceSeriesConfidence + 0.25 * clamp(c.quality, 0, 1),
    0,
    1,
  );
  const members: Candidate[] = [];
  for (let k = index; k >= 0 && members.length < 40; k = slots[k].prev) members.push(slots[k].c);
  return {
    bodyRect: body,
    color: { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b), a: 255 },
    direction: classifyDirection(c, members, o),
    confidence,
    seriesSupport: immediate / 2,
    wickEvidence,
    seriesAnchorCount: slot.len - 1,
    priceSeriesConfidence,
    pitch,
    seriesSpan: clamp((c.cx - members[members.length - 1].cx) / Math.max(1, o.region.x1 - o.region.x0), 0, 1),
  };
}

/**
 * A freshly opened candle is often a one-row doji lying on a current-price
 * line of the same color, which merges it into a long run that no bar can
 * isolate. Probe exactly one pitch to the right of the newest candle: a row
 * filled across the candle width, carrying a vertical wick at its center,
 * is that opening candle. Dashes have no wick and are never accepted.
 */
function probeOpeningCandle(
  last: Candidate,
  pitch: number,
  width: number,
  px: Pixels,
  runs: Runs,
  plotRight: number,
  o: Resolved,
): BitmapRect | null {
  const center = last.cx + pitch;
  const x0 = Math.round(center - width / 2);
  const x1 = x0 + width;
  if (x0 <= last.x + last.w || x1 > Math.min(plotRight, o.region.x1)) return null;
  const centerColumn = Math.floor(center - (width % 2 === 0 ? 0.5 : 0));
  const reach = Math.max(3 * o.dpr, width * 2, last.h);
  const top = Math.max(o.region.y0, Math.floor(last.y - last.wickUp - reach));
  const bottom = Math.min(o.region.y1, Math.ceil(last.y + last.h + last.wickDown + reach));
  const maxBodyHeight = Math.max(2, Math.round(2 * o.dpr));
  const filled = (y: number): boolean => {
    let count = 0;
    for (let x = x0; x < x1; x += 1) count += px.ink[y * px.width + x];
    return count >= width;
  };
  const maxWickWidth = Math.max(1, Math.min(o.wickMaxWidth, width - 2));
  const narrowInk = (y: number, column: number): boolean => {
    if (y < o.region.y0 || y >= o.region.y1 || px.gridColumns[column]) return false;
    const run = findRun(runs, y, column);
    return run >= 0 && runs.x1[run] - runs.x0[run] <= maxWickWidth;
  };
  // An even-width body has two center columns; its wick may sit in either.
  const columns = width % 2 === 0 ? [centerColumn, centerColumn + 1] : [centerColumn];
  const wickLength = (from: number, dir: -1 | 1): number => {
    let best = 0;
    for (const column of columns) {
      let length = 0;
      for (let y = from; length < Math.round(40 * o.dpr) && narrowInk(y, column); y += dir) length += 1;
      best = Math.max(best, length);
    }
    return best;
  };
  for (let y = top; y < bottom; y += 1) {
    if (!filled(y)) continue;
    let end = y + 1;
    while (end < bottom && filled(end)) end += 1;
    const height = end - y;
    if (height <= maxBodyHeight) {
      const up = wickLength(y - 1, -1);
      const down = wickLength(end, 1);
      if (Math.max(up, down) >= 2 * o.dpr) {
        const p = (y * px.width) + x0 + Math.floor(width / 2);
        if (isChromatic(px.r[p], px.g[p], px.b[p], o) || last.chromatic) {
          return { x: x0, y, width, height };
        }
      }
    }
    y = end;
  }
  return null;
}

/**
 * A line drawn over a body edge (for example a current-price line crossing a
 * one-row doji) recolors that edge column and narrows the measured run. When
 * the body is narrower than the series' dominant width, extend it into
 * adjacent inked columns, up to that width.
 */
function restoreBodyWidth(c: Candidate, width: number, px: Pixels, o: Resolved): BitmapRect {
  let x0 = c.x;
  let x1 = c.x + c.w;
  const inkFraction = (x: number): number => {
    if (x < o.region.x0 || x >= o.region.x1) return 0;
    let count = 0;
    for (let y = c.y; y < c.y + c.h; y += 1) count += px.ink[y * px.width + x];
    return count / c.h;
  };
  while (x1 - x0 < width) {
    const left = inkFraction(x0 - 1);
    const right = inkFraction(x1);
    if (Math.max(left, right) < 0.5) break;
    if (left >= right) x0 -= 1;
    else x1 += 1;
  }
  return { x: x0, y: c.y, width: x1 - x0, height: c.h };
}

/* ------------------------------------------------------------------------ */
/* Color helpers                                                            */
/* ------------------------------------------------------------------------ */

function isChromatic(r: number, g: number, b: number, o: Resolved): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  return chroma >= o.minChroma && max > 0 && chroma / max >= o.minSaturation;
}

function hue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return -1;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

type HueFamily = "red" | "green" | "blue" | "other";

function hueFamily(c: RgbColor, o: Resolved): HueFamily {
  if (!isChromatic(c.r, c.g, c.b, o)) return "other";
  const h = hue(c.r, c.g, c.b);
  if (h < 25 || h >= 330) return "red";
  if (h >= 80 && h < 185) return "green";
  if (h >= 185 && h < 260) return "blue";
  return "other";
}

/**
 * Explicit palettes win. Otherwise green means up and blue means down. Red
 * means up when the series also uses blue (the KR/JP convention) and down
 * otherwise (the global convention).
 */
function classifyDirection(
  c: Candidate,
  series: readonly Candidate[],
  o: Resolved,
): CandleDirection {
  const nearest = (palette: readonly RgbColor[]) => palette.reduce(
    (best, color) => Math.min(best, colorDistanceSq(c, color)),
    Number.POSITIVE_INFINITY,
  );
  if (o.bullish.length > 0 || o.bearish.length > 0) {
    const up = nearest(o.bullish);
    const down = nearest(o.bearish);
    if (Math.min(up, down) <= o.colorTolSq * 2) return up <= down ? "up" : "down";
  }
  const family = hueFamily(c, o);
  if (family === "green") return "up";
  if (family === "blue") return "down";
  if (family === "red") {
    return series.some((s) => hueFamily(s, o) === "blue") ? "up" : "down";
  }
  return "unknown";
}

function colorDistanceSq(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

/* ------------------------------------------------------------------------ */
/* Generic helpers                                                          */
/* ------------------------------------------------------------------------ */

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function mode(values: readonly number[]): number {
  const counts = new Map<number, number>();
  let best = values[0];
  let bestCount = 0;
  for (const value of values) {
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function isFiniteRect(rect: BitmapRect): boolean {
  return Number.isFinite(rect.x)
    && Number.isFinite(rect.y)
    && Number.isFinite(rect.width)
    && Number.isFinite(rect.height)
    && rect.width > 0
    && rect.height > 0;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
