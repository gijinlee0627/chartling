import type { CandleTarget, CandleTargetProvider, Point } from "../types";
import { assertPoint, assertPositiveFinite } from "../utils/geometry";

export type CandleTargetListener = (target: CandleTarget | null) => void;

/**
 * Mutable MVP provider populated by a chart click. It deliberately stores page
 * coordinates, so scrolling only changes the page-to-viewport projection.
 */
export class ManualCandleTarget implements CandleTargetProvider {
  private target: CandleTarget | null = null;
  private readonly listeners = new Set<CandleTargetListener>();

  constructor(center?: Point, height = 48) {
    if (center) {
      this.setTarget(center, height);
    }
  }

  getTarget(): CandleTarget | null {
    if (!this.target) return null;

    return {
      coordinateSpace: "page",
      center: { ...this.target.center },
      height: this.target.height,
    };
  }

  setTarget(center: Point, height: number): CandleTarget {
    assertPoint(center, "center");
    assertPositiveFinite(height, "height");

    this.target = {
      coordinateSpace: "page",
      center: { ...center },
      height,
    };
    this.emit();
    return this.getTarget() as CandleTarget;
  }

  setCenter(center: Point): CandleTarget {
    if (!this.target) {
      throw new Error("Cannot set the center before a manual candle target exists.");
    }
    return this.setTarget(center, this.target.height);
  }

  setHeight(height: number): CandleTarget {
    if (!this.target) {
      throw new Error("Cannot set the height before a manual candle target exists.");
    }
    return this.setTarget(this.target.center, height);
  }

  clear(): void {
    if (!this.target) return;
    this.target = null;
    this.emit();
  }

  subscribe(listener: CandleTargetListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.getTarget());
    }
  }
}
