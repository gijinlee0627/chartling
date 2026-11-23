import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { detectLatestCandleBody } from "./canvasCandleDetector";
import {
  resolveCanvasCandleDetectorOptionsForPage,
  resolveCanvasDetectorOptionsForLayer,
} from "./CanvasCandleTargetProvider";
import binanceBreakout from "./fixtures/binance-breakout.json";
import upbitChartiq from "./fixtures/upbit-chartiq.json";
import binanceOriginal from "./fixtures/binance-original-breakout.json";
import tossCompact from "./fixtures/toss-compact.json";
import bithumbBaseline from "./fixtures/bithumb-price-baseline.json";
import upbitNeutralDoji from "./fixtures/upbit-neutral-doji.json";
import upbitOneSidedBreakout from "./fixtures/upbit-one-sided-breakout.json";
import upbitWicklessPredecessor from "./fixtures/upbit-wickless-predecessor.json";
import bithumbShortBreakout from "./fixtures/bithumb-short-breakout.json";

function decode(fixture: typeof binanceBreakout) {
  return {
    width: fixture.width,
    height: fixture.height,
    data: new Uint8ClampedArray(inflateSync(Buffer.from(fixture.rgbaDeflateBase64, "base64"))),
  };
}

// Public logged-out BTC/Samsung charts captured from the actual canvas bitmap.
// These retain overlays, antialiasing and labels that synthetic candles omit.
describe("live canvas regressions", () => {
  it("uses the repeated base pitch when Bithumb wick-bearing anchors skip slots", () => {
    const detection = detectLatestCandleBody(decode(bithumbShortBreakout), {
      ...resolveCanvasDetectorOptionsForLayer(
        resolveCanvasCandleDetectorOptionsForPage("https://www.bithumb.com", ""), true, 32),
      trustedPriceCanvas: true,
      structurallyIsolatedPriceLayer: true,
    });
    expect(detection?.bodyRect).toEqual({ x: 577, y: 29, width: 5, height: 3 });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.7);
  });

  it("re-evaluates consecutive Upbit dojis after the first recovered slot establishes cadence", () => {
    const detection = detectLatestCandleBody(decode(upbitWicklessPredecessor),
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""));
    expect(detection?.bodyRect).toEqual({ x: 655, y: 58, width: 5, height: 1 });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.6);
  });

  it("finds the latest Upbit doji after a breakout with one-sided neutral wicks", () => {
    const detection = detectLatestCandleBody(decode(upbitOneSidedBreakout),
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""));
    expect(detection?.bodyRect).toEqual({ x: 655, y: 35, width: 5, height: 1 });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.5);
  });

  it("keeps volume out of the fixed-wick anchor set during the breakout redraw", () => {
    const source = decode(upbitOneSidedBreakout);
    source.data.fill(0, 0, source.width * 282 * 4);
    expect(detectLatestCandleBody(source,
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""))).toBeNull();
  });

  it.each([1, 2])("restores an observed Upbit neutral doji at DPR %i", (dpr) => {
    const original = decode(upbitNeutralDoji);
    const width = original.width * dpr;
    const height = original.height * dpr;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const from = (Math.floor(y / dpr) * original.width + Math.floor(x / dpr)) * 4;
        data.set(original.data.subarray(from, from + 4), (y * width + x) * 4);
      }
    }
    const detection = detectLatestCandleBody({ width, height, data }, {
      ...resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""),
      devicePixelRatio: dpr,
    });
    expect(detection?.bodyRect).toEqual({ x: 655 * dpr, y: 78 * dpr, width: 5 * dpr, height: dpr });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.6);
  });

  it("does not invent the Upbit doji after its actual neutral core disappears", () => {
    const source = decode(upbitNeutralDoji);
    source.data.fill(0, (78 * source.width + 655) * 4, (78 * source.width + 660) * 4);
    const detection = detectLatestCandleBody(source,
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""));
    expect(detection?.bodyRect.x).not.toBe(655);
  });

  it("does not expand neutral ink that is off the established candle cadence", () => {
    const source = decode(upbitNeutralDoji);
    const start = (78 * source.width + 655) * 4;
    const ink = source.data.slice(start, start + 20);
    source.data.fill(0, start, start + 20);
    source.data.set(ink, start + 3 * 4);
    const detection = detectLatestCandleBody(source,
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""));
    expect(detection?.bodyRect).not.toEqual({ x: 658, y: 78, width: 5, height: 1 });
  });

  it("reacquires Binance Original after an upward breakout without selecting volume", () => {
    const detection = detectLatestCandleBody(decode(binanceOriginal),
      resolveCanvasCandleDetectorOptionsForPage("https://www.binance.com", ""));
    expect(detection?.bodyRect).toEqual({ x: 436, y: 64, width: 5, height: 13 });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.7);
  });

  it.each([
    { site: "tossinvest.com", fixture: tossCompact, gutter: 0,
      expected: { x: 241, y: 26, width: 5, height: 1 } },
    { site: "bithumb.com", fixture: bithumbBaseline, gutter: 32,
      expected: { x: 577, y: 177, width: 5, height: 5 } },
  ])("selects the latest $site body instead of overlapping moving averages", ({ site, fixture, gutter, expected }) => {
    const detection = detectLatestCandleBody(decode(fixture), {
      ...resolveCanvasDetectorOptionsForLayer(
        resolveCanvasCandleDetectorOptionsForPage(`https://${site}`, ""), true, gutter,
      ),
      trustedPriceCanvas: true,
      structurallyIsolatedPriceLayer: true,
    });
    expect(detection?.bodyRect).toEqual(expected);
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.6);
  });

  it("follows the latest Binance breakout candle instead of a moving-average fragment", () => {
    const detection = detectLatestCandleBody(decode(binanceBreakout), {
      ...resolveCanvasDetectorOptionsForLayer(
        resolveCanvasCandleDetectorOptionsForPage("https://www.binance.com", ""), true,
      ),
      trustedPriceCanvas: true,
      structurallyIsolatedPriceLayer: true,
    });
    expect(detection?.bodyRect).toEqual({ x: 429, y: 63, width: 5, height: 8 });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.7);
  });

  it("finds the Upbit basic-chart body with neutral wicks and excludes axis labels and volume", () => {
    const detection = detectLatestCandleBody(decode(upbitChartiq),
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""));
    expect(detection?.bodyRect).toEqual({ x: 655, y: 35, width: 5, height: 42 });
    expect(detection?.priceSeriesConfidence).toBeGreaterThanOrEqual(0.7);
  });

  it("does not attach to the Upbit volume histogram during a price-pane redraw", () => {
    const source = decode(upbitChartiq);
    source.data.fill(0, 0, source.width * 282 * 4);
    expect(detectLatestCandleBody(source,
      resolveCanvasCandleDetectorOptionsForPage("https://www.upbit.com", ""))).toBeNull();
  });
});

// The detector must not depend on site profiles: every capture is replayed
// with no options at all, upscaled to DPR 2, and with its newest candles cut
// away one by one (each cut must reveal exactly the next older candle).
describe("live canvas regressions without any site profile", () => {
  const cases = [
    { name: "binance-breakout", fixture: binanceBreakout, expected: { x: 429, y: 63, width: 5, height: 8 } },
    { name: "upbit-chartiq", fixture: upbitChartiq, expected: { x: 655, y: 35, width: 5, height: 42 } },
    { name: "binance-original-breakout", fixture: binanceOriginal, expected: { x: 436, y: 64, width: 5, height: 13 } },
    { name: "toss-compact", fixture: tossCompact, expected: { x: 241, y: 26, width: 5, height: 1 } },
    { name: "bithumb-price-baseline", fixture: bithumbBaseline, expected: { x: 577, y: 177, width: 5, height: 5 } },
    { name: "upbit-neutral-doji", fixture: upbitNeutralDoji, expected: { x: 655, y: 78, width: 5, height: 1 } },
    { name: "upbit-one-sided-breakout", fixture: upbitOneSidedBreakout, expected: { x: 655, y: 35, width: 5, height: 1 } },
    { name: "upbit-wickless-predecessor", fixture: upbitWicklessPredecessor, expected: { x: 655, y: 58, width: 5, height: 1 } },
    { name: "bithumb-short-breakout", fixture: bithumbShortBreakout, expected: { x: 577, y: 29, width: 5, height: 3 } },
  ];

  it.each(cases)("finds the latest $name body generically", ({ fixture, expected }) => {
    expect(detectLatestCandleBody(decode(fixture))?.bodyRect).toEqual(expected);
  });

  it.each(cases)("finds the latest $name body at DPR 2", ({ fixture, expected }) => {
    const original = decode(fixture);
    const width = original.width * 2;
    const height = original.height * 2;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const from = ((y >> 1) * original.width + (x >> 1)) * 4;
        data.set(original.data.subarray(from, from + 4), (y * width + x) * 4);
      }
    }
    expect(detectLatestCandleBody({ width, height, data }, { devicePixelRatio: 2 })?.bodyRect).toEqual({
      x: expected.x * 2, y: expected.y * 2, width: expected.width * 2, height: expected.height * 2,
    });
  });

  it.each(cases.filter(({ name }) => name !== "toss-compact"))(
    "walks back one candle at a time on $name",
    ({ fixture, expected }) => {
      const bitmap = decode(fixture);
      const pitch = detectLatestCandleBody(bitmap)!.pitch;
      let right = expected.x;
      for (let step = 0; step < 5; step += 1) {
        const detection = detectLatestCandleBody(bitmap, {
          searchRegion: { x: 0, y: 0, width: right, height: bitmap.height },
        });
        expect(detection).not.toBeNull();
        const body = detection!.bodyRect;
        expect(body.x + body.width).toBeLessThanOrEqual(right);
        expect(right - (body.x + body.width)).toBeLessThanOrEqual(pitch);
        right = body.x;
      }
    },
  );
});

// Binance Original paints price and volume (with volume MAs) into one
// bitmap. When the newest price candles are unreadable for a frame, the
// detector must fall back to an older price candle, never to a volume bar.
describe("Binance Original price/volume composite", () => {
  const volumePaneTop = 300;

  it.each([10, 25, 40])("stays in the price pane when the newest %ipx of candles vanish", (cut) => {
    const bitmap = decode(binanceOriginal);
    const eraseFrom = bitmap.width - 160 - cut;
    for (let y = 0; y < 280; y += 1) {
      bitmap.data.fill(0, (y * bitmap.width + eraseFrom) * 4, (y * bitmap.width + bitmap.width) * 4);
    }
    const detection = detectLatestCandleBody(bitmap);
    expect(detection).not.toBeNull();
    expect(detection!.bodyRect.y + detection!.bodyRect.height).toBeLessThan(volumePaneTop);
  });
});
