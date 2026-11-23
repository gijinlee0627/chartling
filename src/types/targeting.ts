import type { AnimationMode, ContactAnchorName, Point } from "./character";

/** Page-space scroll displacement used to convert page points to the viewport. */
export interface ScrollOffset {
  readonly x: number;
  readonly y: number;
}

/**
 * An automatically detected candle body in page space. Page-space data remains
 * stable while the viewport scrolls; its center is the filled body's vertical
 * center and height is measured in CSS pixels. High/low wicks are excluded.
 */
export interface CandleTarget {
  readonly coordinateSpace: "page";
  readonly center: Point;
  readonly height: number;
}

export interface CandleAnchors {
  readonly top: Point;
  readonly bottom: Point;
  readonly center: Point;
}

export interface CandleTargetProvider {
  getTarget(): CandleTarget | null;
}

export type AttachmentMode = Exclude<AnimationMode, "idle">;

export interface AttachmentResolution {
  /** Viewport-space top-left of the unscaled sprite frame. */
  readonly origin: Point;
  readonly targetAnchor: Point;
  readonly mode: AttachmentMode;
  readonly contactAnchorName: ContactAnchorName;
  readonly attachmentFrameIndex: number;
  /** Anchor plus frame offset, still in unscaled sprite-local pixels. */
  readonly effectiveLocalAnchor: Point;
  readonly scale: number;
}
