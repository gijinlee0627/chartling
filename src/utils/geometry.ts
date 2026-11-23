import type { Point, ScrollOffset } from "../types";

export function addPoints(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function subtractPoints(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scalePoint(point: Point, scale: number): Point {
  assertPositiveFinite(scale, "scale");
  return { x: point.x * scale, y: point.y * scale };
}

/** Convert a stable page-space point into current viewport CSS coordinates. */
export function pagePointToViewport(point: Point, scroll: ScrollOffset): Point {
  assertPoint(point, "point");
  assertPoint(scroll, "scroll");
  return { x: point.x - scroll.x, y: point.y - scroll.y };
}

/** Convert a viewport CSS point into stable page-space coordinates. */
export function viewportPointToPage(point: Point, scroll: ScrollOffset): Point {
  assertPoint(point, "point");
  assertPoint(scroll, "scroll");
  return { x: point.x + scroll.x, y: point.y + scroll.y };
}

/**
 * Resolve a sprite-local point through per-frame translation and character
 * scale into viewport space. `origin` is the viewport-space frame top-left.
 */
export function spriteLocalPointToViewport(
  origin: Point,
  localPoint: Point,
  frameOffset: Point,
  scale: number,
): Point {
  assertPoint(origin, "origin");
  assertPoint(localPoint, "localPoint");
  assertPoint(frameOffset, "frameOffset");
  assertPositiveFinite(scale, "scale");

  return {
    x: origin.x + (localPoint.x + frameOffset.x) * scale,
    y: origin.y + (localPoint.y + frameOffset.y) * scale,
  };
}

/** Inverse of spriteLocalPointToViewport for solving the frame origin. */
export function solveViewportOrigin(
  targetPoint: Point,
  localPoint: Point,
  frameOffset: Point,
  scale: number,
): Point {
  assertPoint(targetPoint, "targetPoint");
  assertPoint(localPoint, "localPoint");
  assertPoint(frameOffset, "frameOffset");
  assertPositiveFinite(scale, "scale");

  return {
    x: targetPoint.x - (localPoint.x + frameOffset.x) * scale,
    y: targetPoint.y - (localPoint.y + frameOffset.y) * scale,
  };
}

export function assertPoint(value: Point, name: string): void {
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) {
    throw new TypeError(`${name} must contain finite x and y coordinates.`);
  }
}

export function assertPositiveFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number.`);
  }
}

