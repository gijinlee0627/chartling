import type { CandleAnchors, CandleTarget, ScrollOffset } from "../types";
import { assertPoint, assertPositiveFinite, pagePointToViewport } from "../utils/geometry";

export const ZERO_SCROLL: ScrollOffset = Object.freeze({ x: 0, y: 0 });

/** Calculate viewport-space top, bottom, and center sockets for a page target. */
export function getCandleAnchors(
  target: CandleTarget,
  scroll: ScrollOffset = ZERO_SCROLL,
): CandleAnchors {
  if (target.coordinateSpace !== "page") {
    throw new TypeError("Candle targets must use page coordinates.");
  }
  assertPoint(target.center, "target.center");
  assertPositiveFinite(target.height, "target.height");

  const pageTop = {
    x: target.center.x,
    y: target.center.y - target.height / 2,
  };
  const pageBottom = {
    x: target.center.x,
    y: target.center.y + target.height / 2,
  };

  return {
    top: pagePointToViewport(pageTop, scroll),
    bottom: pagePointToViewport(pageBottom, scroll),
    center: pagePointToViewport(target.center, scroll),
  };
}
