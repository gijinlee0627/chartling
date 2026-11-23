/** A point measured in CSS pixels unless a more specific space is documented. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type Rect = Point & Size;

export const ANIMATION_MODES = ["idle", "long", "short"] as const;

export type AnimationMode = (typeof ANIMATION_MODES)[number];

export const CONTACT_ANCHOR_NAMES = ["longContact", "shortContact"] as const;

export type ContactAnchorName = (typeof CONTACT_ANCHOR_NAMES)[number];

/** Zero-based cell coordinates in the sprite sheet. */
export interface SpriteCell {
  readonly column: number;
  readonly row: number;
}

export interface FrameContactAnchors {
  /** Sprite-local point that touches the bottom of a candle in LONG mode. */
  readonly longContact?: Point;
  /** Sprite-local point that touches the top of a candle in SHORT mode. */
  readonly shortContact?: Point;
}

export interface AnimationFrameDefinition {
  /** How long this pose remains visible at playback speed 1. */
  readonly durationMs: number;
  readonly sprite: SpriteCell;
  /** Signed sprite-local translation applied before scale. */
  readonly offset: Point;
  /** Optional frame-specific physical sockets, in sprite-local pixels. */
  readonly anchors?: FrameContactAnchors;
}

export interface AnimationDefinition {
  readonly loop: boolean;
  readonly frames: readonly AnimationFrameDefinition[];
}

export interface ContactAnimationDefinition extends AnimationDefinition {
  /** Zero-based impact/contact frame used to solve magnetic placement. */
  readonly attachmentFrame: number;
}

export interface CharacterAnimations {
  readonly idle: AnimationDefinition;
  readonly long: ContactAnimationDefinition;
  readonly short: ContactAnimationDefinition;
}

export interface SpriteSheetDefinition {
  /** Pack-relative asset path. Remote/evaluable URLs are intentionally invalid. */
  readonly path: string;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly imageWidth: number;
  readonly imageHeight: number;
}

/**
 * Portable character-pack schema. Coordinates inside frames and anchors are
 * unscaled sprite-local pixels with (0, 0) at the frame's top-left corner.
 */
export interface CharacterDefinition {
  readonly schemaVersion: 2;
  readonly minimumEngineVersion: string;
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly description: string;
  readonly sprite: SpriteSheetDefinition;
  readonly animations: CharacterAnimations;
}
