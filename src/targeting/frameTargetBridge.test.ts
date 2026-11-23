import { describe, expect, it } from "vitest";
import {
  chooseAutomaticCandleTarget,
  createFrameTargetEnvelope,
  FRAME_TARGET_MESSAGE_TYPE,
  isFrameTargetEnvelope,
  projectFrameTargetEnvelope,
  reconcileFrameTargetEnvelope,
} from "./frameTargetBridge";
import type { AutomaticCandleTargetSnapshot } from "./CanvasCandleTargetProvider";

const trackingSnapshot: AutomaticCandleTargetSnapshot = {
  status: "tracking",
  target: {
    coordinateSpace: "page",
    center: { x: 120, y: 240 },
    height: 40,
  },
  confidence: 0.91,
  adapterName: "generic-canvas-2d",
  bodyRect: { x: 112, y: 220, width: 16, height: 40 },
  surfaceRect: { x: 40, y: 100, width: 452, height: 100 },
  direction: "up",
};

const scanningSnapshot: AutomaticCandleTargetSnapshot = {
  status: "scanning",
  target: null,
  confidence: 0,
  adapterName: "generic-canvas-2d",
  bodyRect: null,
  direction: null,
};

function createTrackingSnapshotAt(
  bodyX: number,
  bodyY = 220,
): AutomaticCandleTargetSnapshot {
  return {
    ...trackingSnapshot,
    target: {
      ...trackingSnapshot.target!,
      center: { x: bodyX + 8, y: bodyY + 20 },
    },
    bodyRect: { x: bodyX, y: bodyY, width: 16, height: 40 },
  };
}

function createTrackingSnapshotWithSurface(
  bodyRect: NonNullable<AutomaticCandleTargetSnapshot["bodyRect"]>,
  surfaceRect: NonNullable<AutomaticCandleTargetSnapshot["surfaceRect"]>,
): AutomaticCandleTargetSnapshot {
  return {
    ...trackingSnapshot,
    target: {
      coordinateSpace: "page",
      center: {
        x: bodyRect.x + bodyRect.width / 2,
        y: bodyRect.y + bodyRect.height / 2,
      },
      height: bodyRect.height,
    },
    bodyRect,
    surfaceRect,
  };
}

function createFrameFixture(...sources: Window[]) {
  const frames = sources.map((source, index) => ({
    contentWindow: source,
    getBoundingClientRect: () => ({ left: 300 + index * 600, top: 150, width: 600, height: 400 }),
  }));
  return {
    parentDocument: {
      querySelectorAll: () => frames,
    } as unknown as Document,
    parentWindow: {
      scrollX: 0,
      scrollY: 0,
    } as Window & typeof globalThis,
  };
}

describe("frame candle target bridge", () => {
  it("drops a hidden TradingView frame after switching to Upbit's basic chart", () => {
    const source = {} as Window;
    let hidden = false;
    const frame = {
      contentWindow: source,
      getBoundingClientRect: () => hidden
        ? { left: 0, top: 0, width: 0, height: 0 }
        : { left: 0, top: 127, width: 990, height: 451 },
    };
    const parentDocument = { querySelectorAll: () => [frame] } as unknown as Document;
    const parentWindow = { scrollX: 0, scrollY: 0 } as Window & typeof globalThis;
    const envelope = createFrameTargetEnvelope(trackingSnapshot, parentWindow);
    const active = reconcileFrameTargetEnvelope(null, envelope, source,
      parentDocument, parentWindow, 0);
    expect(active).not.toBeNull();
    hidden = true;
    expect(projectFrameTargetEnvelope(envelope, source, parentDocument, parentWindow)).toBeNull();
    expect(reconcileFrameTargetEnvelope(active, envelope, source,
      parentDocument, parentWindow, 500)).toBeNull();
  });

  it("creates and validates a serializable child-frame envelope", () => {
    const envelope = createFrameTargetEnvelope(
      trackingSnapshot,
      { scrollX: 4, scrollY: 8 } as Window & typeof globalThis,
    );

    expect(envelope).toMatchObject({
      type: FRAME_TARGET_MESSAGE_TYPE,
      scrollX: 4,
      scrollY: 8,
      snapshot: trackingSnapshot,
    });
    expect(isFrameTargetEnvelope(envelope)).toBe(true);
    expect(isFrameTargetEnvelope({ type: FRAME_TARGET_MESSAGE_TYPE })).toBe(false);
    expect(isFrameTargetEnvelope({
      ...envelope,
      snapshot: {
        ...trackingSnapshot,
        target: {
          ...trackingSnapshot.target,
          center: { x: Number.NaN, y: 240 },
        },
      },
    })).toBe(false);
    expect(isFrameTargetEnvelope({
      ...envelope,
      snapshot: {
        ...trackingSnapshot,
        surfaceRect: { x: 40, y: 100, width: -1, height: 100 },
      },
    })).toBe(false);
  });

  it("projects child page coordinates through the live iframe rectangle", () => {
    const source = {} as Window;
    const iframe = {
      contentWindow: source,
      getBoundingClientRect: () => ({ left: 300, top: 150, width: 600, height: 400 }),
    };
    const parentDocument = {
      querySelectorAll: () => [iframe],
    } as unknown as Document;
    const parentWindow = { scrollX: 20, scrollY: 30 } as Window & typeof globalThis;
    const projected = projectFrameTargetEnvelope(
      createFrameTargetEnvelope(
        trackingSnapshot,
        { scrollX: 10, scrollY: 5 } as Window & typeof globalThis,
      ),
      source,
      parentDocument,
      parentWindow,
    );

    expect(projected?.adapterName).toBe("generic-canvas-2d/iframe");
    expect(projected?.bodyRect).toEqual({
      x: 422,
      y: 395,
      width: 16,
      height: 40,
    });
    expect(projected?.surfaceRect).toEqual({
      x: 350,
      y: 275,
      width: 452,
      height: 100,
    });
    expect(projected?.target?.center).toEqual({ x: 430, y: 415 });
  });

  it("projects through a scaled bordered iframe and derives center from the body", () => {
    const source = {} as Window;
    const iframe = {
      contentWindow: source,
      offsetWidth: 500,
      offsetHeight: 375,
      clientLeft: 2,
      clientTop: 3,
      getBoundingClientRect: () => ({
        left: 300,
        top: 150,
        width: 400,
        height: 300,
      }),
    };
    const parentDocument = {
      querySelectorAll: () => [iframe],
    } as unknown as Document;
    const parentWindow = { scrollX: 20, scrollY: 30 } as Window & typeof globalThis;
    const inconsistentTargetSnapshot: AutomaticCandleTargetSnapshot = {
      ...trackingSnapshot,
      target: {
        coordinateSpace: "page",
        center: { x: 999, y: 999 },
        height: 1,
      },
    };
    const projected = projectFrameTargetEnvelope(
      createFrameTargetEnvelope(
        inconsistentTargetSnapshot,
        { scrollX: 10, scrollY: 5 } as Window & typeof globalThis,
      ),
      source,
      parentDocument,
      parentWindow,
    );

    expect(projected?.bodyRect?.x).toBeCloseTo(403.2);
    expect(projected?.bodyRect?.y).toBeCloseTo(354.4);
    expect(projected?.bodyRect?.width).toBeCloseTo(12.8);
    expect(projected?.bodyRect?.height).toBeCloseTo(32);
    expect(projected?.surfaceRect?.x).toBeCloseTo(345.6);
    expect(projected?.surfaceRect?.y).toBeCloseTo(258.4);
    expect(projected?.surfaceRect?.width).toBeCloseTo(361.6);
    expect(projected?.surfaceRect?.height).toBeCloseTo(80);
    expect(projected?.target?.center.x).toBeCloseTo(409.6);
    expect(projected?.target?.center.y).toBeCloseTo(370.4);
    expect(projected?.target?.height).toBeCloseTo(32);
  });

  it("accepts a legacy frame snapshot without a surface rectangle", () => {
    const source = {} as Window;
    const legacySnapshot = { ...trackingSnapshot };
    delete legacySnapshot.surfaceRect;
    const { parentDocument, parentWindow } = createFrameFixture(source);
    const projected = projectFrameTargetEnvelope(
      createFrameTargetEnvelope(
        legacySnapshot,
        { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
      ),
      source,
      parentDocument,
      parentWindow,
    );

    expect(projected?.bodyRect).not.toBeNull();
    expect(projected?.surfaceRect).toBeNull();
  });

  it("rejects messages that do not come from a live iframe", () => {
    const parentDocument = {
      querySelectorAll: () => [],
    } as unknown as Document;
    const envelope = createFrameTargetEnvelope(
      trackingSnapshot,
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );

    expect(projectFrameTargetEnvelope(
      envelope,
      {} as Window,
      parentDocument,
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    )).toBeNull();
  });

  it("refreshes an active frame lease when the same stable target sends a heartbeat", () => {
    const source = {} as Window;
    const { parentDocument, parentWindow } = createFrameFixture(source);
    const envelope = createFrameTargetEnvelope(
      trackingSnapshot,
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const initial = reconcileFrameTargetEnvelope(
      null,
      envelope,
      source,
      parentDocument,
      parentWindow,
      0,
    );
    const afterFirstHeartbeat = reconcileFrameTargetEnvelope(
      initial,
      envelope,
      source,
      parentDocument,
      parentWindow,
      1_500,
    );
    const afterSecondHeartbeat = reconcileFrameTargetEnvelope(
      afterFirstHeartbeat,
      envelope,
      source,
      parentDocument,
      parentWindow,
      3_000,
    );

    expect(afterSecondHeartbeat?.source).toBe(source);
    expect(afterSecondHeartbeat?.receivedAt).toBe(3_000);
    expect(afterSecondHeartbeat?.envelope).toBe(envelope);
  });

  it("does not let a different iframe steal a fresh active target", () => {
    const activeSource = {} as Window;
    const competingSource = {} as Window;
    const { parentDocument, parentWindow } = createFrameFixture(
      activeSource,
      competingSource,
    );
    const activeEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(112),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const competingEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(420),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const active = reconcileFrameTargetEnvelope(
      null,
      activeEnvelope,
      activeSource,
      parentDocument,
      parentWindow,
      100,
    );
    const reconciled = reconcileFrameTargetEnvelope(
      active,
      competingEnvelope,
      competingSource,
      parentDocument,
      parentWindow,
      700,
    );

    expect(reconciled).toBe(active);
    expect(reconciled?.source).toBe(activeSource);
    expect(reconciled?.receivedAt).toBe(100);
  });

  it("releases the target when the active frame reports a loss", () => {
    // The child provider already tolerates brief misses before it reports
    // not-found, so the parent must not keep projecting a stale candle.
    const source = {} as Window;
    const { parentDocument, parentWindow } = createFrameFixture(source);
    const activeEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(112),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const notFoundEnvelope = createFrameTargetEnvelope(
      { ...scanningSnapshot, status: "not-found" },
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const active = reconcileFrameTargetEnvelope(
      null, activeEnvelope, source, parentDocument, parentWindow, 100,
    );
    expect(active).not.toBeNull();
    expect(reconcileFrameTargetEnvelope(
      active, notFoundEnvelope, source, parentDocument, parentWindow, 700,
    )).toBeNull();
  });

  it("ignores a not-found report from a frame that is not active", () => {
    const activeSource = {} as Window;
    const otherSource = {} as Window;
    const { parentDocument, parentWindow } = createFrameFixture(activeSource, otherSource);
    const activeEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(112),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const notFoundEnvelope = createFrameTargetEnvelope(
      { ...scanningSnapshot, status: "not-found" },
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const active = reconcileFrameTargetEnvelope(
      null, activeEnvelope, activeSource, parentDocument, parentWindow, 100,
    );
    expect(reconcileFrameTargetEnvelope(
      active, notFoundEnvelope, otherSource, parentDocument, parentWindow, 700,
    )).toBe(active);
  });

  it("allows another iframe to take over after the active source becomes stale", () => {
    const activeSource = {} as Window;
    const replacementSource = {} as Window;
    const { parentDocument, parentWindow } = createFrameFixture(
      activeSource,
      replacementSource,
    );
    const activeEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(112),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const replacementEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(420),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const active = reconcileFrameTargetEnvelope(
      null, activeEnvelope, activeSource, parentDocument, parentWindow, 100,
    );
    const replacement = reconcileFrameTargetEnvelope(
      active, replacementEnvelope, replacementSource, parentDocument, parentWindow, 2_101,
    );

    expect(replacement?.source).toBe(replacementSource);
    expect(replacement?.envelope).toBe(replacementEnvelope);
    expect(replacement?.receivedAt).toBe(2_101);
  });

  it.each([
    ["the next candle", createTrackingSnapshotAt(132, 90)],
    ["a far jump after the chart was panned", createTrackingSnapshotAt(460, 60)],
    [
      "the same candle after RSI shrinks the price pane",
      createTrackingSnapshotWithSurface(
        { x: 760, y: 186, width: 8, height: 12 },
        { x: 40, y: 100, width: 856, height: 186 },
      ),
    ],
  ])("follows %s from the active iframe immediately", (_label, nextSnapshot) => {
    const source = {} as Window;
    const { parentDocument, parentWindow } = createFrameFixture(source);
    const activeEnvelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(112, 220),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const nextEnvelope = createFrameTargetEnvelope(
      nextSnapshot,
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const active = reconcileFrameTargetEnvelope(
      null, activeEnvelope, source, parentDocument, parentWindow, 100,
    );
    const next = reconcileFrameTargetEnvelope(
      active, nextEnvelope, source, parentDocument, parentWindow, 600,
    );

    expect(next?.source).toBe(source);
    expect(next?.envelope).toBe(nextEnvelope);
    expect(next?.receivedAt).toBe(600);
  });

  it("keeps a valid top-level canvas target ahead of an iframe target", () => {
    const topLevelSnapshot = createTrackingSnapshotAt(900, 300);
    const frameSnapshot = createTrackingSnapshotAt(112, 220);

    expect(chooseAutomaticCandleTarget(
      topLevelSnapshot,
      frameSnapshot,
      true,
    )).toBe(topLevelSnapshot);
    expect(chooseAutomaticCandleTarget(
      scanningSnapshot,
      frameSnapshot,
      true,
    )).toBe(frameSnapshot);
    expect(chooseAutomaticCandleTarget(
      scanningSnapshot,
      frameSnapshot,
      false,
    )).toBe(scanningSnapshot);
  });

  it("ignores a chart frame that another panel covers at the candle", () => {
    const source = {} as Window;
    const frame = {
      contentWindow: source,
      getBoundingClientRect: () => ({ left: 300, top: 150, width: 600, height: 400 }),
    };
    const tradesPanel = { closest: () => null };
    const envelope = createFrameTargetEnvelope(
      createTrackingSnapshotAt(112),
      { scrollX: 0, scrollY: 0 } as Window & typeof globalThis,
    );
    const coveredDocument = {
      querySelectorAll: () => [frame],
      elementsFromPoint: () => [tradesPanel],
    } as unknown as Document;
    const visibleDocument = {
      querySelectorAll: () => [frame],
      elementsFromPoint: () => [frame],
    } as unknown as Document;
    const parentWindow = { scrollX: 0, scrollY: 0 } as Window & typeof globalThis;
    expect(projectFrameTargetEnvelope(envelope, source, coveredDocument, parentWindow)).toBeNull();
    expect(projectFrameTargetEnvelope(envelope, source, visibleDocument, parentWindow)?.target).not.toBeNull();
  });
});
