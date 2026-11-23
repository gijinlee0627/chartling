/**
 * Deterministic synthetic candlestick-chart renderer used by detector tests.
 *
 * It draws the features that make real charts hard: gridlines, moving-average
 * overlays crossing bodies, a volume pane with the same colors, an in-bitmap
 * price axis with labels, a current-price line and badge, dojis and wickless
 * bodies. Each chart reports the exact body rectangle of its newest candle.
 */
import type { BitmapRect, RgbaBitmap } from "./canvasCandleDetector";

export interface SyntheticChartOptions {
  readonly seed: number;
  readonly width?: number;
  readonly height?: number;
  readonly dpr?: number;
  /**
   * Adds conditions common on live pages: zoomed-out dense candles, price
   * gaps between sessions, and a breakout move in the newest candles.
   */
  readonly stress?: boolean;
}

export interface SyntheticChart {
  readonly bitmap: RgbaBitmap;
  readonly latestBody: BitmapRect;
  readonly pitch: number;
  readonly description: string;
  /** Top of the volume pane in bitmap pixels, or the bitmap height when absent. */
  readonly volumeTop: number;
}

type Rgba = readonly [number, number, number, number];

interface Theme {
  readonly name: string;
  readonly background: Rgba;
  readonly grid: Rgba;
  readonly text: Rgba;
}

const THEMES: readonly Theme[] = [
  { name: "light", background: [255, 255, 255, 255], grid: [236, 236, 236, 255], text: [120, 120, 120, 255] },
  { name: "dark", background: [19, 23, 34, 255], grid: [42, 46, 57, 255], text: [140, 145, 160, 255] },
  { name: "transparent", background: [0, 0, 0, 0], grid: [54, 60, 72, 50], text: [146, 154, 165, 230] },
];

const PALETTES: ReadonlyArray<{ name: string; up: Rgba; down: Rgba }> = [
  { name: "green-red", up: [38, 166, 154, 255], down: [239, 83, 80, 255] },
  { name: "red-blue", up: [221, 60, 69, 255], down: [19, 117, 236, 255] },
  { name: "binance", up: [14, 203, 129, 255], down: [246, 70, 93, 255] },
  { name: "toss", up: [240, 68, 82, 255], down: [49, 130, 246, 255] },
];

const MA_COLORS: readonly Rgba[] = [
  [255, 152, 0, 255],
  [156, 39, 176, 255],
  [33, 150, 243, 220],
  [232, 136, 136, 255],
];

class Random {
  private state: number;
  constructor(seed: number) {
    this.state = (seed * 2654435761) >>> 0 || 1;
  }
  next(): number {
    // xorshift32
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(values: readonly T[]): T {
    return values[Math.floor(this.next() * values.length)];
  }
  chance(probability: number): boolean {
    return this.next() < probability;
  }
}

class Canvas {
  readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number, background: Rgba) {
    this.data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) this.data.set(background, i * 4);
  }

  blend(x: number, y: number, color: Rgba, coverage = 1): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    const sa = (color[3] / 255) * coverage;
    if (sa <= 0) return;
    const da = this.data[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k += 1) {
      const value = oa > 0 ? (color[k] * sa + this.data[i + k] * da * (1 - sa)) / oa : 0;
      this.data[i + k] = Math.round(value);
    }
    this.data[i + 3] = Math.round(oa * 255);
  }

  fillRect(x: number, y: number, w: number, h: number, color: Rgba): void {
    for (let yy = y; yy < y + h; yy += 1) {
      for (let xx = x; xx < x + w; xx += 1) this.blend(xx, yy, color);
    }
  }

  /** Antialiased line by supersampled distance to the segment. */
  line(x0: number, y0: number, x1: number, y1: number, thickness: number, color: Rgba): void {
    const minX = Math.floor(Math.min(x0, x1) - thickness - 1);
    const maxX = Math.ceil(Math.max(x0, x1) + thickness + 1);
    const minY = Math.floor(Math.min(y0, y1) - thickness - 1);
    const maxY = Math.ceil(Math.max(y0, y1) + thickness + 1);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lengthSq = dx * dx + dy * dy || 1;
    const half = thickness / 2;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lengthSq));
        const distance = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
        const coverage = Math.max(0, Math.min(1, half + 0.5 - distance));
        if (coverage > 0) this.blend(x, y, color, coverage);
      }
    }
  }
}

export function renderSyntheticChart(options: SyntheticChartOptions): SyntheticChart {
  const random = new Random(options.seed);
  const dpr = options.dpr ?? 1;
  const width = Math.round((options.width ?? random.int(420, 760)) * dpr);
  const height = Math.round((options.height ?? random.int(220, 420)) * dpr);
  const theme = random.pick(THEMES);
  const palette = random.pick(PALETTES);
  const canvas = new Canvas(width, height, theme.background);

  const stress = options.stress === true;
  const dense = stress && random.chance(0.3);
  const candleWidth = (dense ? random.pick([2, 3, 3]) : random.pick([3, 5, 5, 7, 9, 11])) * dpr;
  const pitch = candleWidth
    + (dense ? random.int(1, 2) : random.int(1, Math.max(2, Math.round(candleWidth / dpr * 0.8)))) * dpr;
  const finalBreakout = stress && random.chance(0.35);
  const gapChance = stress ? 0.04 : 0;
  const hasAxis = random.chance(0.5);
  const axisWidth = hasAxis ? random.int(56, 80) * dpr : 0;
  const plotRight = width - axisWidth;
  const hasVolume = random.chance(0.6);
  const volumeHeight = hasVolume ? Math.round(height * 0.22) : 0;
  const priceTop = Math.round(10 * dpr);
  const tightPanes = stress && hasVolume && random.chance(0.6);
  const priceBottom = height - volumeHeight - Math.round((hasVolume ? (tightPanes ? 5 : 14) : 8) * dpr);
  const volumeMa = stress && hasVolume && random.chance(0.7);
  const volumeMaPoints: Array<[number, number]> = [];
  const rightMargin = random.int(0, 4) * pitch + random.int(2, 8) * dpr;
  const neutralDojis = random.chance(0.3);

  // Gridlines stop at the plot's right edge when an in-bitmap axis exists.
  const gridRight = hasAxis ? plotRight : width;
  for (let y = priceTop + 20 * dpr; y < height; y += Math.round(55 * dpr)) {
    canvas.fillRect(0, Math.round(y), gridRight, Math.max(1, Math.round(dpr)), theme.grid);
  }
  for (let x = Math.round(70 * dpr); x < gridRight; x += Math.round(120 * dpr)) {
    canvas.fillRect(x, 0, Math.max(1, Math.round(dpr)), height, theme.grid);
  }

  // Random-walk OHLC series ending near the plot's right edge.
  const count = Math.floor((plotRight - rightMargin - candleWidth) / pitch);
  const candles: Array<{ open: number; close: number; high: number; low: number; volume: number }> = [];
  let price = 100;
  const volatility = random.pick([0.4, 0.8, 1.5]);
  for (let i = 0; i < count; i += 1) {
    // A session gap opens the candle away from the previous close.
    if (random.chance(gapChance)) price += (random.chance(0.5) ? 1 : -1) * volatility * random.int(4, 10);
    const open = price;
    let close = open + (random.next() - 0.5) * volatility * 2 + (random.chance(0.03) ? (random.next() - 0.5) * 12 : 0);
    if (finalBreakout && i >= count - random.int(1, 3)) close = open + (random.chance(0.5) ? 1 : -1) * volatility * random.int(6, 14);
    if (random.chance(0.08)) close = open;

    const high = Math.max(open, close) + (random.chance(0.15) ? 0 : random.next() * volatility);
    const low = Math.min(open, close) - (random.chance(0.15) ? 0 : random.next() * volatility);
    candles.push({ open, close, high, low, volume: 0.1 + random.next() });
    price = close;
  }
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = Number.NEGATIVE_INFINITY;
  for (const c of candles) {
    minPrice = Math.min(minPrice, c.low);
    maxPrice = Math.max(maxPrice, c.high);
  }
  const span = Math.max(1e-6, maxPrice - minPrice);
  const toY = (value: number) => priceTop + ((maxPrice - value) / span) * (priceBottom - priceTop);

  let latestBody: BitmapRect = { x: 0, y: 0, width: 0, height: 0 };
  const centers: number[] = [];
  const wickWidth = Math.max(1, Math.round(dpr));
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const x = Math.round(plotRight - rightMargin - (candles.length - i) * pitch);
    const center = x + Math.floor(candleWidth / 2);
    centers.push(center + 0.5);
    const up = c.close >= c.open;
    const color = up ? palette.up : palette.down;
    const top = Math.round(toY(Math.max(c.open, c.close)));
    const bottom = Math.max(top + Math.max(1, Math.round(dpr)), Math.round(toY(Math.min(c.open, c.close))));
    const isDoji = c.open === c.close;
    const bodyColor = isDoji && neutralDojis ? theme.text : color;
    canvas.fillRect(center, Math.round(toY(c.high)), wickWidth, top - Math.round(toY(c.high)), bodyColor);
    canvas.fillRect(center, bottom, wickWidth, Math.round(toY(c.low)) - bottom, bodyColor);
    canvas.fillRect(x, top, candleWidth, bottom - top, bodyColor);
    if (i === candles.length - 1) latestBody = { x, y: top, width: candleWidth, height: bottom - top };

    if (hasVolume) {
      const barHeight = Math.max(1, Math.round(c.volume * (volumeHeight - 6 * dpr)));
      volumeMaPoints.push([centers[centers.length - 1], height - barHeight - Math.round(2 * dpr)]);
      canvas.fillRect(x, height - barHeight - Math.round(2 * dpr), candleWidth, barHeight, color);
    }
  }

  // A volume moving average drawn over the volume bars (Binance style).
  if (volumeMa) {
    const smoothed = volumeMaPoints.map((_, i) => {
      let sum = 0;
      let n = 0;
      for (let k = Math.max(0, i - 6); k <= i; k += 1) {
        sum += volumeMaPoints[k][1];
        n += 1;
      }
      return [volumeMaPoints[i][0], sum / n] as [number, number];
    });
    for (let i = 1; i < smoothed.length; i += 1) {
      canvas.line(smoothed[i - 1][0], smoothed[i - 1][1], smoothed[i][0], smoothed[i][1], 1.5 * dpr, [92, 192, 222, 255]);
    }
  }

  // Moving averages crossing the bodies.
  const maCount = random.int(1, 3);
  for (let m = 0; m < maCount; m += 1) {
    const period = random.pick([5, 10, 20, 60]);
    const color = random.pick(MA_COLORS);
    const thickness = random.pick([1, 1, 1.5, 2]) * dpr;
    let previous: [number, number] | null = null;
    for (let i = 0; i < candles.length; i += 1) {
      let sum = 0;
      let n = 0;
      for (let k = Math.max(0, i - period + 1); k <= i; k += 1) {
        sum += candles[k].close;
        n += 1;
      }
      const point: [number, number] = [centers[i], toY(sum / n)];
      if (previous) canvas.line(previous[0], previous[1], point[0], point[1], thickness, color);
      previous = point;
    }
  }

  // Current-price line in the latest candle's color, plus an axis badge.
  const last = candles[candles.length - 1];
  const lastColor = last.close >= last.open ? palette.up : palette.down;
  const priceY = Math.round(toY(last.close));
  if (random.chance(0.7)) {
    const dash = random.int(2, 6) * dpr;
    const gap = random.int(2, 6) * dpr;
    for (let x = 0; x < plotRight; x += dash + gap) {
      canvas.fillRect(x, priceY, Math.min(dash, plotRight - x), Math.max(1, Math.round(dpr)), lastColor);
    }
  }
  if (hasAxis) {
    // Tick labels: rows of narrow glyph strokes.
    for (let y = priceTop + 16 * dpr; y < priceBottom; y += Math.round(55 * dpr)) {
      drawLabel(canvas, plotRight + 6 * dpr, Math.round(y), dpr, theme.text, random);
    }
    const badgeHeight = Math.round(16 * dpr);
    const badgeTop = priceY - Math.round(badgeHeight / 2);
    canvas.fillRect(plotRight + 2 * dpr, badgeTop, axisWidth - 4 * dpr, badgeHeight, lastColor);
    drawLabel(canvas, plotRight + 6 * dpr, badgeTop + Math.round(4 * dpr), dpr, [255, 255, 255, 255], random);
  }

  return {
    bitmap: { width, height, data: canvas.data },
    latestBody,
    pitch,
    volumeTop: hasVolume ? height - volumeHeight : height,
    description: `seed=${options.seed} ${theme.name} ${palette.name} w=${candleWidth} p=${pitch} dpr=${dpr}`
      + ` axis=${hasAxis} volume=${hasVolume} ma=${maCount} neutralDoji=${neutralDojis}`
      + (stress ? ` tight=${tightPanes} volMA=${volumeMa}` : ""),
  };
}

/** Digit-like glyphs: vertical and horizontal strokes about 8 CSS px tall. */
function drawLabel(canvas: Canvas, x: number, y: number, dpr: number, color: Rgba, random: Random): void {
  const glyphHeight = Math.round(8 * dpr);
  const stroke = Math.max(1, Math.round(dpr));
  let cursor = x;
  const glyphs = random.int(6, 9);
  for (let g = 0; g < glyphs; g += 1) {
    const glyphWidth = Math.round(random.pick([4, 5, 5]) * dpr);
    if (random.chance(0.15)) {
      canvas.fillRect(cursor, y + glyphHeight - stroke, stroke, stroke * 2, color);
      cursor += Math.round(3 * dpr);
      continue;
    }
    canvas.fillRect(cursor, y, stroke, glyphHeight, color);
    canvas.fillRect(cursor + glyphWidth - stroke, y, stroke, glyphHeight, color);
    canvas.fillRect(cursor, y, glyphWidth, stroke, color);
    canvas.fillRect(cursor, y + glyphHeight - stroke, glyphWidth, stroke, color);
    if (random.chance(0.5)) canvas.fillRect(cursor, y + Math.round(glyphHeight / 2), glyphWidth, stroke, color);
    cursor += glyphWidth + Math.round(2 * dpr);
  }
}
