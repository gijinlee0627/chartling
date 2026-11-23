import {
  ANIMATION_MODES,
  type AnimationDefinition,
  type AnimationFrameDefinition,
  type AnimationMode,
  type CharacterDefinition,
} from "../types";
import { assertPositiveFinite } from "../utils/geometry";

export const DEFAULT_MAX_ANIMATION_DELTA_MS = 100;

export interface AnimationClockOptions {
  readonly initialMode?: AnimationMode;
  readonly speed?: number;
  /** Caps a single foreground update after stalls or timer throttling. */
  readonly maxDeltaMs?: number;
  readonly visible?: boolean;
}

export interface AnimationClockSnapshot {
  readonly mode: AnimationMode;
  readonly frameIndex: number;
  readonly frame: AnimationFrameDefinition;
  readonly frameElapsedMs: number;
  readonly frameProgress: number;
  readonly animationElapsedMs: number;
  readonly animationDurationMs: number;
  readonly loopCount: number;
  readonly complete: boolean;
  readonly speed: number;
  readonly visible: boolean;
}

/**
 * Deterministic, renderer-independent sprite timeline. The host owns the RAF
 * loop and visibility event, which keeps this class portable outside the DOM.
 */
export class AnimationClock {
  private mode: AnimationMode;
  private speed: number;
  private readonly maxDeltaMs: number;
  private visible: boolean;
  private lastTimestampMs: number | null = null;
  private animationElapsedMs = 0;
  private loopCount = 0;

  constructor(
    private readonly definition: CharacterDefinition,
    options: AnimationClockOptions = {},
  ) {
    this.mode = options.initialMode ?? "idle";
    assertAnimationMode(this.mode);
    this.speed = options.speed ?? 1;
    assertPositiveFinite(this.speed, "speed");
    this.maxDeltaMs = options.maxDeltaMs ?? DEFAULT_MAX_ANIMATION_DELTA_MS;
    assertPositiveFinite(this.maxDeltaMs, "maxDeltaMs");
    this.visible = options.visible ?? true;
    validateTimeline(this.animation);
  }

  get current(): AnimationClockSnapshot {
    const animation = this.animation;
    const duration = getAnimationDuration(animation);
    const location = locateFrame(animation, this.animationElapsedMs, duration);
    return {
      mode: this.mode,
      frameIndex: location.frameIndex,
      frame: animation.frames[location.frameIndex],
      frameElapsedMs: location.frameElapsedMs,
      frameProgress: location.frameProgress,
      animationElapsedMs: this.animationElapsedMs,
      animationDurationMs: duration,
      loopCount: this.loopCount,
      complete: !animation.loop && this.animationElapsedMs >= duration,
      speed: this.speed,
      visible: this.visible,
    };
  }

  /** Advance using a monotonic timestamp such as requestAnimationFrame's value. */
  tick(nowMs: number): AnimationClockSnapshot {
    assertTimestamp(nowMs);

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = nowMs;
      return this.current;
    }

    const rawDeltaMs = nowMs - this.lastTimestampMs;
    this.lastTimestampMs = nowMs;
    if (!this.visible || rawDeltaMs <= 0) return this.current;

    const elapsedMs = Math.min(rawDeltaMs, this.maxDeltaMs) * this.speed;
    if (!Number.isFinite(elapsedMs)) {
      throw new RangeError("The scaled animation delta is too large.");
    }
    this.advance(elapsedMs);
    return this.current;
  }

  /**
   * Change state synchronously and expose frame zero immediately. Re-selecting
   * the active mode is a no-op; call reset() when an explicit replay is wanted.
   */
  setMode(mode: AnimationMode, nowMs?: number): AnimationClockSnapshot {
    assertAnimationMode(mode);
    if (mode === this.mode) return this.current;

    this.mode = mode;
    validateTimeline(this.animation);
    this.reset(nowMs);
    return this.current;
  }

  setSpeed(speed: number): AnimationClockSnapshot {
    assertPositiveFinite(speed, "speed");
    this.speed = speed;
    return this.current;
  }

  /**
   * Pause without accumulating hidden-tab time. The next tick after either
   * visibility transition establishes a fresh baseline when `nowMs` is omitted.
   */
  setVisible(visible: boolean, nowMs?: number): AnimationClockSnapshot {
    if (typeof visible !== "boolean") {
      throw new TypeError("visible must be a boolean.");
    }
    if (nowMs !== undefined) assertTimestamp(nowMs);
    this.visible = visible;
    this.lastTimestampMs = nowMs ?? null;
    return this.current;
  }

  reset(nowMs?: number): AnimationClockSnapshot {
    if (nowMs !== undefined) assertTimestamp(nowMs);
    this.animationElapsedMs = 0;
    this.loopCount = 0;
    this.lastTimestampMs = nowMs ?? null;
    return this.current;
  }

  private get animation(): AnimationDefinition {
    return this.definition.animations[this.mode];
  }

  private advance(deltaMs: number): void {
    const animation = this.animation;
    const duration = getAnimationDuration(animation);
    const nextElapsedMs = this.animationElapsedMs + deltaMs;

    if (!animation.loop) {
      this.animationElapsedMs = Math.min(nextElapsedMs, duration);
      return;
    }

    const completedLoops = Math.floor(nextElapsedMs / duration);
    this.loopCount += completedLoops;
    this.animationElapsedMs = nextElapsedMs % duration;
  }
}

export function getAnimationDuration(animation: AnimationDefinition): number {
  return animation.frames.reduce((total, frame) => total + frame.durationMs, 0);
}

function locateFrame(
  animation: AnimationDefinition,
  elapsedMs: number,
  durationMs: number,
): { frameIndex: number; frameElapsedMs: number; frameProgress: number } {
  if (!animation.loop && elapsedMs >= durationMs) {
    const frameIndex = animation.frames.length - 1;
    const duration = animation.frames[frameIndex].durationMs;
    return { frameIndex, frameElapsedMs: duration, frameProgress: 1 };
  }

  let frameStartMs = 0;
  for (let index = 0; index < animation.frames.length; index += 1) {
    const frame = animation.frames[index];
    const frameEndMs = frameStartMs + frame.durationMs;
    if (elapsedMs < frameEndMs) {
      const frameElapsedMs = elapsedMs - frameStartMs;
      return {
        frameIndex: index,
        frameElapsedMs,
        frameProgress: frameElapsedMs / frame.durationMs,
      };
    }
    frameStartMs = frameEndMs;
  }

  // Floating-point rounding at a loop seam should resolve to its first frame.
  return { frameIndex: 0, frameElapsedMs: 0, frameProgress: 0 };
}

function validateTimeline(animation: AnimationDefinition): void {
  if (animation.frames.length === 0) {
    throw new RangeError("An animation must contain at least one frame.");
  }
  for (const frame of animation.frames) {
    assertPositiveFinite(frame.durationMs, "frame.durationMs");
  }
}

function assertAnimationMode(value: string): asserts value is AnimationMode {
  if (!(ANIMATION_MODES as readonly string[]).includes(value)) {
    throw new RangeError(`Unknown animation mode: ${value}`);
  }
}

function assertTimestamp(value: number): void {
  if (!Number.isFinite(value)) {
    throw new TypeError("Animation timestamp must be finite.");
  }
}

