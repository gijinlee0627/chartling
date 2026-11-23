import { describe, expect, it } from "vitest";
import { detectLatestCandleBody, type RgbaBitmap } from "./canvasCandleDetector";
import { renderSyntheticChart } from "./syntheticChart";

type Rgb = readonly [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const GREEN: Rgb = [38, 166, 154];
const RED: Rgb = [239, 83, 80];
const BLUE: Rgb = [19, 117, 236];
const KR_RED: Rgb = [221, 60, 69];
const GRAY: Rgb = [120, 120, 120];

/** Minimal pixel canvas for hand-built chart scenes. */
class Scene {
  readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number, background: Rgb = WHITE) {
    this.data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) this.data.set([...background, 255], i * 4);
  }
  rect(x: number, y: number, w: number, h: number, color: Rgb): this {
    for (let yy = Math.max(0, y); yy < Math.min(this.height, y + h); yy += 1) {
      for (let xx = Math.max(0, x); xx < Math.min(this.width, x + w); xx += 1) {
        this.data.set([...color, 255], (yy * this.width + xx) * 4);
      }
    }
    return this;
  }
  /** Body plus a centered one-pixel wick from `high` to `low`. */
  candle(x: number, top: number, height: number, color: Rgb, high = top - 6, low = top + height + 6, width = 7): this {
    const center = x + Math.floor(width / 2);
    this.rect(center, high, 1, low - high, color);
    return this.rect(x, top, width, height, color);
  }
  get bitmap(): RgbaBitmap {
    return { width: this.width, height: this.height, data: this.data };
  }
}

/** A gently trending series of `count` candles ending at `lastX`. */
function series(scene: Scene, lastX: number, count: number, pitch = 11, colors: [Rgb, Rgb] = [GREEN, RED]) {
  const bodies: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const x = lastX - (count - 1 - i) * pitch;
    const top = 80 + Math.round(Math.sin(i * 0.7) * 20) + (i % 3) * 4;
    const height = 8 + (i * 5) % 14;
    scene.candle(x, top, height, i % 2 === 0 ? colors[0] : colors[1]);
    bodies.push({ x, y: top, w: 7, h: height });
  }
  return bodies;
}

describe("detectLatestCandleBody: basic geometry", () => {
  it("returns the newest body without its wick", () => {
    const scene = new Scene(400, 220);
    const bodies = series(scene, 340, 20);
    const last = bodies[bodies.length - 1];
    const detection = detectLatestCandleBody(scene.bitmap);
    expect(detection?.bodyRect).toEqual({ x: last.x, y: last.y, width: last.w, height: last.h });
    expect(detection?.pitch).toBeCloseTo(11, 0);
    expect(detection?.seriesAnchorCount).toBeGreaterThanOrEqual(5);
  });

  it("scales with the device pixel ratio", () => {
    const scene = new Scene(800, 440);
    for (let i = 0; i < 20; i += 1) {
      const x = 680 - (19 - i) * 22;
      const top = 160 + Math.round(Math.sin(i * 0.7) * 40);
      const height = 16 + ((i * 10) % 28);
      scene.rect(x + 6, top - 12, 2, height + 24, i % 2 ? RED : GREEN);
      scene.rect(x, top, 14, height, i % 2 ? RED : GREEN);
    }
    const detection = detectLatestCandleBody(scene.bitmap, { devicePixelRatio: 2 });
    expect(detection?.bodyRect.x).toBe(680);
    expect(detection?.bodyRect.width).toBe(14);
  });

  it("respects the search region", () => {
    const scene = new Scene(400, 220);
    const bodies = series(scene, 340, 20);
    const cut = bodies[bodies.length - 3].x + 7;
    const detection = detectLatestCandleBody(scene.bitmap, {
      searchRegion: { x: 0, y: 0, width: cut, height: 220 },
    });
    expect(detection?.bodyRect.x).toBe(bodies[bodies.length - 3].x);
  });

  it("fails closed on empty, tiny or malformed input", () => {
    expect(detectLatestCandleBody(new Scene(300, 200).bitmap)).toBeNull();
    expect(detectLatestCandleBody({ width: 4, height: 4, data: new Uint8ClampedArray(64) })).toBeNull();
    expect(detectLatestCandleBody({ width: 100, height: 100, data: new Uint8ClampedArray(10) })).toBeNull();
  });

  it("accepts a lone body only on a proven price canvas", () => {
    const scene = new Scene(300, 200).candle(200, 80, 20, RED);
    expect(detectLatestCandleBody(scene.bitmap)).toBeNull();
    expect(detectLatestCandleBody(scene.bitmap, { trustedPriceCanvas: true })?.bodyRect)
      .toEqual({ x: 200, y: 80, width: 7, height: 20 });
  });
});

describe("detectLatestCandleBody: rejections", () => {
  it("ignores a volume histogram that shares the candle colors and pitch", () => {
    const scene = new Scene(400, 300);
    const bodies = series(scene, 340, 20);
    for (let i = 0; i < 20; i += 1) {
      const height = 10 + ((i * 17) % 40);
      scene.rect(340 - (19 - i) * 11, 290 - height, 7, height, i % 2 === 0 ? GREEN : RED);
    }
    const last = bodies[bodies.length - 1];
    expect(detectLatestCandleBody(scene.bitmap)?.bodyRect.y).toBe(last.y);
  });

  it("returns nothing when only a histogram is visible", () => {
    const scene = new Scene(400, 300);
    for (let i = 0; i < 20; i += 1) {
      const height = 10 + ((i * 17) % 40);
      scene.rect(340 - (19 - i) * 11, 290 - height, 7, height, i % 2 === 0 ? GREEN : RED);
    }
    expect(detectLatestCandleBody(scene.bitmap)).toBeNull();
  });

  it("ignores fragments of a filled price badge to the right", () => {
    const scene = new Scene(460, 220);
    const bodies = series(scene, 340, 20);
    // Badge with white "digits" splitting it into candle-width fragments.
    scene.rect(352, 92, 70, 16, RED);
    for (let x = 356; x < 418; x += 12) scene.rect(x, 96, 1, 8, WHITE).rect(x + 6, 96, 1, 8, WHITE);
    expect(detectLatestCandleBody(scene.bitmap)?.bodyRect.x).toBe(bodies[bodies.length - 1].x);
  });

  it("ignores dashes of a current-price line beyond the newest candle", () => {
    const scene = new Scene(460, 220);
    const bodies = series(scene, 340, 20);
    const last = bodies[bodies.length - 1];
    for (let x = 0; x < 460; x += 11) scene.rect(x, last.y, 7, 1, RED);
    expect(detectLatestCandleBody(scene.bitmap)?.bodyRect.x).toBe(last.x);
  });

  it("excludes an in-bitmap price axis whose gridlines stop at the plot edge", () => {
    const scene = new Scene(460, 220);
    for (let y = 30; y < 220; y += 40) scene.rect(0, y, 380, 1, [200, 200, 200]);
    const bodies = series(scene, 340, 20);
    // Axis labels made of candle-width glyph strokes.
    for (let y = 26; y < 220; y += 40) {
      for (let x = 388; x < 450; x += 9) scene.rect(x, y, 6, 2, GRAY).rect(x + 2, y + 2, 1, 6, GRAY).rect(x, y + 8, 6, 2, GRAY);
    }
    expect(detectLatestCandleBody(scene.bitmap)?.bodyRect.x).toBe(bodies[bodies.length - 1].x);
  });

  it("does not treat a vertical gridline through a body as its wick", () => {
    const scene = new Scene(400, 300);
    for (let x = 23; x < 400; x += 66) scene.rect(x, 0, 1, 300, [210, 210, 210]);
    for (let i = 0; i < 20; i += 1) {
      const height = 10 + ((i * 17) % 40);
      scene.rect(340 - (19 - i) * 11, 290 - height, 7, height, i % 2 === 0 ? GREEN : RED);
    }
    expect(detectLatestCandleBody(scene.bitmap)).toBeNull();
  });
});

describe("detectLatestCandleBody: live candle states", () => {
  it("re-joins a body split by a crossing moving-average line", () => {
    const scene = new Scene(400, 220);
    const bodies = series(scene, 340, 20);
    const last = bodies[bodies.length - 1];
    scene.rect(330, last.y + 4, 30, 2, [255, 152, 0]);
    expect(detectLatestCandleBody(scene.bitmap)?.bodyRect).toEqual({
      x: last.x, y: last.y, width: last.w, height: last.h,
    });
  });

  it("finds a freshly opened doji with a wick on a same-colored price line", () => {
    const scene = new Scene(460, 220);
    const bodies = series(scene, 340, 20);
    const previous = bodies[bodies.length - 1];
    const y = previous.y + 2;
    // A solid price line in the doji's color swallows the one-row body.
    scene.rect(0, y, 460, 1, RED);
    scene.rect(351 + 3, y - 4, 1, 9, RED);
    expect(detectLatestCandleBody(scene.bitmap)?.bodyRect).toEqual({ x: 351, y, width: 7, height: 1 });
  });

  it("classifies direction from the color convention", () => {
    // The newest candle uses the second palette entry.
    const global = new Scene(400, 220);
    series(global, 340, 20, 11, [GREEN, RED]);
    expect(detectLatestCandleBody(global.bitmap)?.direction).toBe("down");

    const globalUp = new Scene(400, 220);
    series(globalUp, 340, 20, 11, [RED, GREEN]);
    expect(detectLatestCandleBody(globalUp.bitmap)?.direction).toBe("up");

    const korean = new Scene(400, 220);
    series(korean, 340, 20, 11, [BLUE, KR_RED]);
    expect(detectLatestCandleBody(korean.bitmap)?.direction).toBe("up");
  });
});

/**
 * Randomized charts across themes, palettes, widths, pitches, overlays,
 * volume panes and in-bitmap axes. "Gross" means more than 1.5 candle
 * pitches away from the true newest body: the failure the user perceives as
 * the pet jumping somewhere unrelated.
 */
describe("detectLatestCandleBody: synthetic chart corpus", () => {
  it.each([
    { dpr: 1, seeds: 120, minExact: 0.88, maxGross: 0.03 },
    { dpr: 2, seeds: 40, minExact: 0.85, maxGross: 0.05 },
  ])("finds the newest candle at DPR $dpr", ({ dpr, seeds, minExact, maxGross }) => {
    let exact = 0;
    let gross = 0;
    for (let seed = 1; seed <= seeds; seed += 1) {
      const chart = renderSyntheticChart({ seed: 90_000 + seed + dpr * 1_000, dpr });
      const detection = detectLatestCandleBody(chart.bitmap, { devicePixelRatio: dpr });
      const expected = chart.latestBody;
      if (!detection) {
        gross += 1;
        continue;
      }
      const got = detection.bodyRect;
      const dx = Math.abs(got.x + got.width / 2 - (expected.x + expected.width / 2));
      const overlaps = got.y <= expected.y + expected.height + 1 && got.y + got.height >= expected.y - 1;
      if (dx <= Math.max(1, expected.width * 0.25) && overlaps) exact += 1;
      else if (dx > chart.pitch * 1.5) gross += 1;
    }
    expect(exact / seeds).toBeGreaterThanOrEqual(minExact);
    expect(gross / seeds).toBeLessThanOrEqual(maxGross);
  }, 60_000);
});

describe("detectLatestCandleBody: volume pane directly below the price pane", () => {
  it("does not move into volume bars split by antialiasing and a volume MA", () => {
    const scene = new Scene(420, 300);
    const bodies = series(scene, 340, 20);
    for (let i = 0; i < 20; i += 1) {
      const x = 340 - (19 - i) * 11;
      const height = 12 + ((i * 23) % 70);
      const top = 290 - height;
      const color = i % 2 === 0 ? GREEN : RED;
      scene.rect(x, top, 7, height, color);
      // Antialiased top and bottom rows in a lighter shade split off the bar.
      scene.rect(x, top - 1, 7, 1, [color[0] + 10, color[1] + 60, color[2] + 60]);
      scene.rect(x, 290, 7, 1, [color[0] - 30, color[1] - 30, color[2] - 30]);
      // A volume moving average lends some bars a stroke above them.
      scene.rect(x + 3, top - 6, 1, 5, [92, 192, 222]);
    }
    const last = bodies[bodies.length - 1];
    const detection = detectLatestCandleBody(scene.bitmap);
    expect(detection?.bodyRect.x).toBe(last.x);
    expect(detection?.bodyRect.y).toBe(last.y);
  });

  it.each([1, 2])("stays in the price pane on stressed charts at DPR %i", (dpr) => {
    // Tight panes, volume MAs, dense zoomed-out candles, gaps and breakouts.
    const seeds = dpr === 1 ? 120 : 50;
    let inVolume = 0;
    let exact = 0;
    for (let seed = 1; seed <= seeds; seed += 1) {
      const chart = renderSyntheticChart({ seed: 300_000 + seed + dpr * 7_000, dpr, stress: true });
      const detection = detectLatestCandleBody(chart.bitmap, { devicePixelRatio: dpr });
      if (!detection) continue;
      const got = detection.bodyRect;
      const expected = chart.latestBody;
      if (got.y >= chart.volumeTop - 2) inVolume += 1;
      if (Math.abs(got.x + got.width / 2 - (expected.x + expected.width / 2)) <= Math.max(1, expected.width * 0.25)) {
        exact += 1;
      }
    }
    expect(inVolume / seeds).toBeLessThanOrEqual(0.01);
    expect(exact / seeds).toBeGreaterThanOrEqual(0.85);
  }, 60_000);
});

describe("detectLatestCandleBody: labels in the candle colors", () => {
  // Toss paints high/low notes such as "47,701원 (+0.08%, 11.23 17:38)" in
  // the down color right next to the newest candles. On a zoomed-in chart
  // the glyph strokes outnumber the candles and must not win.
  it.each([
    { candles: 8, glyphs: 30 },
    { candles: 6, glyphs: 40 },
    { candles: 5, glyphs: 24 },
  ])("ignores a $glyphs-glyph label beside $candles wide candles", ({ candles, glyphs }) => {
    const scene = new Scene(700, 400, [24, 25, 30]);
    const blue: Rgb = [49, 130, 246];
    const red: Rgb = [240, 68, 82];
    let last = { x: 0, y: 0, height: 0 };
    for (let i = 0; i < candles; i += 1) {
      const x = 200 + i * 33;
      const top = 150 + i * 6;
      const height = 10 + ((i * 7) % 18);
      scene.candle(x, top, height, i % 3 === 0 ? red : blue, top - 6, top + height + 6, 24);
      last = { x, y: top, height };
    }
    for (let g = 0, x = last.x - 60; g < glyphs; g += 1, x += 7) {
      scene.rect(x, 240, 2, 10, blue).rect(x + 4, 240, 2, 10, blue);
    }
    const detection = detectLatestCandleBody(scene.bitmap, { trustedPriceCanvas: true });
    expect(detection?.bodyRect).toEqual({ x: last.x, y: last.y, width: 24, height: last.height });
  });
});
