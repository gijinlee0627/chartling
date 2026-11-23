import type {
  AnimationFrameDefinition,
  AnimationMode,
  AttachmentMode,
  AttachmentResolution,
  CandleAnchors,
  CharacterDefinition,
  ContactAnchorName,
  Point,
  Rect,
} from "../types";
import {
  assertPoint,
  assertPositiveFinite,
  solveViewportOrigin,
  spriteLocalPointToViewport,
} from "../utils/geometry";

/**
 * Keep the SHORT impact face clear of the filled candle body. This is a
 * viewport/CSS-pixel placement policy, not a character-pack anchor offset:
 * the authored hammer socket remains the physical edge of the tool, while the
 * target remains derived from bodyTop rather than the wick high.
 */
export const SHORT_BODY_CLEARANCE_PX = 6;
/** Keep the LONG character visibly below the filled candle body. */
export const LONG_BODY_CLEARANCE_PX = 6;
/** Leave native price labels visually separate from an auto-fitted companion. */
export const ATTACHED_SURFACE_EDGE_GAP_PX = 4;
/** Never collapse an attached companion below the UI's smallest visible size. */
export const MIN_VISIBLE_ATTACHED_SCALE = 0.5;

export function getContactAnchorName(mode: AttachmentMode): ContactAnchorName {
  return mode === "long" ? "longContact" : "shortContact";
}

export function getTargetAnchorForMode(anchors: CandleAnchors, mode: AttachmentMode): Point {
  if (mode === "long") {
    return {
      x: anchors.bottom.x,
      y: anchors.bottom.y + LONG_BODY_CLEARANCE_PX,
    };
  }
  return {
    x: anchors.top.x,
    y: anchors.top.y - SHORT_BODY_CLEARANCE_PX,
  };
}

/**
 * Solve the constant viewport origin from the animation's declared impact
 * frame. Other frames retain their own offsets/anchor trajectories around this
 * origin, so only the authored attachment frame is pinned to the candle.
 */
export function resolveAttachment(
  definition: CharacterDefinition,
  mode: AttachmentMode,
  targetAnchor: Point,
  scale: number,
): AttachmentResolution {
  assertPoint(targetAnchor, "targetAnchor");
  assertPositiveFinite(scale, "scale");

  const animation = definition.animations[mode];
  const attachmentFrameIndex = animation.attachmentFrame;
  const frame = animation.frames[attachmentFrameIndex];
  if (!frame) {
    throw new RangeError(
      `${mode}.attachmentFrame ${attachmentFrameIndex} is outside the animation frame list.`,
    );
  }

  const contactAnchorName = getContactAnchorName(mode);
  const localAnchor = frame.anchors?.[contactAnchorName];
  if (!localAnchor) {
    throw new Error(
      `${mode} attachment frame ${attachmentFrameIndex} has no ${contactAnchorName} anchor.`,
    );
  }

  const origin = solveViewportOrigin(targetAnchor, localAnchor, frame.offset, scale);

  return {
    origin,
    targetAnchor: { ...targetAnchor },
    mode,
    contactAnchorName,
    attachmentFrameIndex,
    effectiveLocalAnchor: {
      x: localAnchor.x + frame.offset.x,
      y: localAnchor.y + frame.offset.y,
    },
    scale,
  };
}

/** Convenience API when only the viewport-space frame origin is needed. */
export function resolveAttachedOrigin(
  definition: CharacterDefinition,
  mode: AttachmentMode,
  targetAnchor: Point,
  scale: number,
): Point {
  return resolveAttachment(definition, mode, targetAnchor, scale).origin;
}

/**
 * Reduce only the runtime attached scale when a centered contact socket would
 * let any frame cross the selected price surface. The user's stored scale
 * remains authoritative whenever it fits, while the visible 0.5x floor keeps
 * compact or newly resized panes from making the companion disappear.
 */
export function fitAttachedScaleWithinSurfaceBounds(
  definition: CharacterDefinition,
  attachmentMode: AttachmentMode,
  renderedMode: AnimationMode,
  targetAnchor: Point,
  requestedScale: number,
  surfaceRect: Rect,
  edgeGap = ATTACHED_SURFACE_EDGE_GAP_PX,
): number {
  assertPoint(targetAnchor, "targetAnchor");
  assertPositiveFinite(requestedScale, "requestedScale");
  assertPoint(surfaceRect, "surfaceRect");
  assertPositiveFinite(surfaceRect.width, "surfaceRect.width");
  assertPositiveFinite(surfaceRect.height, "surfaceRect.height");
  if (!Number.isFinite(edgeGap) || edgeGap < 0) {
    throw new RangeError("edgeGap must be a finite, non-negative number.");
  }

  const unitAttachment = resolveAttachment(
    definition,
    attachmentMode,
    targetAnchor,
    1,
  );
  const contactX = unitAttachment.effectiveLocalAnchor.x;
  const renderedFrames = definition.animations[renderedMode].frames;
  let leftReach = 0;
  let rightReach = 0;
  let topReach = 0;
  let bottomReach = 0;
  for (const frame of renderedFrames) {
    leftReach = Math.max(leftReach, contactX - frame.offset.x);
    rightReach = Math.max(
      rightReach,
      frame.offset.x + definition.sprite.frameWidth - contactX,
    );
    topReach = Math.max(
      topReach,
      unitAttachment.effectiveLocalAnchor.y - frame.offset.y,
    );
    bottomReach = Math.max(
      bottomReach,
      frame.offset.y
        + definition.sprite.frameHeight
        - unitAttachment.effectiveLocalAnchor.y,
    );
  }

  const safeLeft = surfaceRect.x + edgeGap;
  const safeRight = surfaceRect.x + surfaceRect.width - edgeGap;
  const leftRoom = Math.max(0, targetAnchor.x - safeLeft);
  const rightRoom = Math.max(0, safeRight - targetAnchor.x);
  const safeTop = surfaceRect.y + edgeGap;
  const safeBottom = surfaceRect.y + surfaceRect.height - edgeGap;
  const topRoom = Math.max(0, targetAnchor.y - safeTop);
  const bottomRoom = Math.max(0, safeBottom - targetAnchor.y);
  const leftCap = leftReach > 0 ? leftRoom / leftReach : Number.POSITIVE_INFINITY;
  const rightCap = rightReach > 0 ? rightRoom / rightReach : Number.POSITIVE_INFINITY;
  const topCap = topReach > 0 ? topRoom / topReach : Number.POSITIVE_INFINITY;
  const bottomCap = bottomReach > 0
    ? bottomRoom / bottomReach
    : Number.POSITIVE_INFINITY;
  const fittedScale = Math.min(
    requestedScale,
    leftCap,
    rightCap,
    topCap,
    bottomCap,
  );

  // RSI/indicator changes can resize the price pane and briefly put the tracked
  // body on the safe boundary. Prefer a small, visible companion over collapsing
  // it to an imperceptible epsilon; detector guards still prevent attachment to
  // the indicator or its labels.
  return Math.min(
    requestedScale,
    Math.max(MIN_VISIBLE_ATTACHED_SCALE, fittedScale),
  );
}

/** @deprecated Use fitAttachedScaleWithinSurfaceBounds for indicator-safe fit. */
export function fitAttachedScaleWithinHorizontalBounds(
  definition: CharacterDefinition,
  attachmentMode: AttachmentMode,
  renderedMode: AnimationMode,
  targetAnchor: Point,
  requestedScale: number,
  surfaceRect: Rect,
  edgeGap = ATTACHED_SURFACE_EDGE_GAP_PX,
): number {
  return fitAttachedScaleWithinSurfaceBounds(
    definition,
    attachmentMode,
    renderedMode,
    targetAnchor,
    requestedScale,
    surfaceRect,
    edgeGap,
  );
}

/** Resolve the authored contact point for any current frame, useful in debug UI. */
export function resolveFrameContactPoint(
  definition: CharacterDefinition,
  mode: AttachmentMode,
  frameIndex: number,
  origin: Point,
  scale: number,
): Point | null {
  const frame = definition.animations[mode].frames[frameIndex];
  if (!frame) return null;

  const localAnchor = frame.anchors?.[getContactAnchorName(mode)];
  if (!localAnchor) return null;

  return spriteLocalPointToViewport(origin, localAnchor, frame.offset, scale);
}

/** Viewport box occupied by the currently translated sprite frame. */
export function getFrameViewportRect(
  definition: CharacterDefinition,
  frame: AnimationFrameDefinition,
  origin: Point,
  scale: number,
): Rect {
  assertPoint(origin, "origin");
  assertPositiveFinite(scale, "scale");
  return {
    x: origin.x + frame.offset.x * scale,
    y: origin.y + frame.offset.y * scale,
    width: definition.sprite.frameWidth * scale,
    height: definition.sprite.frameHeight * scale,
  };
}
