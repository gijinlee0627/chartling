import { describe, expect, it } from "vitest";
import {
  classifyTossCandlePaint,
  isTossSecuritiesPage,
  selectRightmostTossSvgCandle,
  type TossSvgCandleCandidate,
} from "./SvgCandleTargetProvider";

function candidate(
  x: number,
  width: number,
  direction: TossSvgCandleCandidate["direction"] = "up",
  height = 10,
): TossSvgCandleCandidate {
  return {
    bodyRect: { x, y: 20, width, height },
    direction,
  };
}

describe("Toss SVG candle recognition", () => {
  it("maps Toss design tokens to the Korean-market candle direction", () => {
    expect(classifyTossCandlePaint("var(--tw-adaptive-color-red600)"))
      .toBe("up");
    expect(classifyTossCandlePaint("VAR(--TW-ADAPTIVE-COLOR-BLUE600)"))
      .toBe("down");
    expect(classifyTossCandlePaint("var(--tw-adaptive-color-grey400)"))
      .toBeNull();
    expect(classifyTossCandlePaint("rgb(255, 0, 0)"))
      .toBeNull();
  });

  it("selects the rightmost valid filled body, not merely the widest body", () => {
    const leftWide = candidate(100, 12);
    const latest = candidate(140, 3, "down");
    const invalidDoji = candidate(160, 0, "up", 1);

    expect(selectRightmostTossSvgCandle([
      leftWide,
      latest,
      invalidDoji,
    ])).toBe(latest);
  });

  it("recognizes Toss top pages and same-origin about:blank chart contexts", () => {
    expect(isTossSecuritiesPage(
      "https://www.tossinvest.com/?focusedProductCode=A005930",
      "",
    )).toBe(true);
    expect(isTossSecuritiesPage(
      "about:blank",
      "https://www.tossinvest.com/stocks/A005930/order",
    )).toBe(true);
    expect(isTossSecuritiesPage(
      "https://www.upbit.com/exchange?code=CRIX.UPBIT.KRW-BTC",
      "",
    )).toBe(false);
  });
});
