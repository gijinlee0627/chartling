/**
 * Ground truth for "is this chart actually visible here?".
 *
 * Pages keep charts that are not shown: a preloaded chart iframe parked
 * behind another panel, a canvas covered by a trades list, a chart in an
 * inactive tab. Their pixels can still be read and can look like a perfectly
 * good candle series. Asking the browser which element is on top at the
 * detected point filters all of these, on any site.
 */

const EXTENSION_SELECTOR = "[data-chartling-extension]";

/**
 * True when the topmost page element at a viewport point is accepted by
 * `accepts`. The extension's own overlay is ignored. Environments without
 * hit testing (tests, unusual documents) are treated as visible.
 */
export function isTopmostAt(
  targetDocument: Document,
  viewportX: number,
  viewportY: number,
  accepts: (element: Element) => boolean,
): boolean {
  if (typeof targetDocument.elementsFromPoint !== "function") return true;
  if (!Number.isFinite(viewportX) || !Number.isFinite(viewportY)) return false;
  for (const element of targetDocument.elementsFromPoint(viewportX, viewportY)) {
    if (element.closest?.(EXTENSION_SELECTOR)) continue;
    return accepts(element);
  }
  return false;
}

/**
 * A chart is usually a stack of sibling canvases (series, crosshair, hit
 * layers) under transparent DOM layers: interaction surfaces, legends,
 * tooltips and labels. Those do not hide the candle. The canvas counts as
 * hidden only when another chart surface (a canvas or a frame outside its
 * own widget) is on top at that point.
 */
export function isCanvasVisibleAt(
  targetDocument: Document,
  canvas: HTMLCanvasElement,
  viewportX: number,
  viewportY: number,
): boolean {
  let container: Element | null = canvas;
  for (let depth = 0; depth < 3 && container?.parentElement; depth += 1) {
    container = container.parentElement;
  }
  return isTopmostAt(targetDocument, viewportX, viewportY, (element) => {
    if (element === canvas || container?.contains(element)) return true;
    const tag = element.tagName?.toUpperCase();
    return tag !== "CANVAS" && tag !== "IFRAME";
  });
}
