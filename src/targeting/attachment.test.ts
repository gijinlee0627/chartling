import defaultCharacterJson from "../../public/characters/default/character.json";
import { describe, expect, it } from "vitest";
import { parseCharacterDefinition } from "../characters";
import { ManualCandleTarget } from "./ManualCandleTarget";
import {
  ATTACHED_SURFACE_EDGE_GAP_PX,
  fitAttachedScaleWithinSurfaceBounds,
  getFrameViewportRect,
  getTargetAnchorForMode,
  LONG_BODY_CLEARANCE_PX,
  MIN_VISIBLE_ATTACHED_SCALE,
  resolveAttachedOrigin,
  resolveFrameContactPoint,
  SHORT_BODY_CLEARANCE_PX,
} from "./attachment";
import { getCandleAnchors } from "./candleAnchors";
import { projectBitmapBodyRectToPage } from "./CanvasCandleTargetProvider";

const definition = parseCharacterDefinition(defaultCharacterJson);

describe("candle targeting and magnetic attachment", () => {
  it("projects a stable page-space candle into viewport anchors", () => {
    const provider = new ManualCandleTarget({ x: 500, y: 1_000 }, 60);
    const target = provider.getTarget();
    expect(target).not.toBeNull();

    const anchors = getCandleAnchors(target!, { x: 10, y: 800 });
    expect(anchors).toEqual({
      top: { x: 490, y: 170 },
      bottom: { x: 490, y: 230 },
      center: { x: 490, y: 200 },
    });
  });

  it("includes attachment-frame offset and scale when solving LONG placement", () => {
    const targetAnchor = { x: 320, y: 200 };
    const origin = resolveAttachedOrigin(definition, "long", targetAnchor, 2);

    // LONG contact is {48,10}, with attachment-frame offset {0,-2}.
    expect(origin).toEqual({ x: 224, y: 184 });
    expect(resolveFrameContactPoint(definition, "long", 4, origin, 2)).toEqual(
      targetAnchor,
    );
  });

  it("keeps the SHORT impact socket a fixed CSS-pixel clearance above bodyTop", () => {
    const anchors = {
      top: { x: 320, y: 200 },
      bottom: { x: 320, y: 260 },
      center: { x: 320, y: 230 },
    };
    const shortTarget = getTargetAnchorForMode(anchors, "short");

    expect(shortTarget).toEqual({
      x: anchors.top.x,
      y: anchors.top.y - SHORT_BODY_CLEARANCE_PX,
    });
    expect(getTargetAnchorForMode(anchors, "long")).toEqual({
      x: anchors.bottom.x,
      y: anchors.bottom.y + LONG_BODY_CLEARANCE_PX,
    });

    for (const scale of [0.5, 0.75, 1.5, 3]) {
      const origin = resolveAttachedOrigin(definition, "short", shortTarget, scale);
      expect(resolveFrameContactPoint(definition, "short", 4, origin, scale)).toEqual(
        shortTarget,
      );
    }
  });

  it("keeps LONG below bodyBottom and SHORT above bodyTop after projection", () => {
    const projected = projectBitmapBodyRectToPage(
      { x: 740, y: 120, width: 32, height: 48 },
      2_400,
      1_200,
      {
        x: 20,
        y: 40,
        left: 20,
        top: 40,
        right: 1_220,
        bottom: 640,
        width: 1_200,
        height: 600,
        toJSON: () => ({}),
      },
      80,
      160,
    );
    const anchors = getCandleAnchors(projected.target, { x: 80, y: 160 });
    const viewportBody = {
      x: projected.bodyRect.x - 80,
      y: projected.bodyRect.y - 160,
      width: projected.bodyRect.width,
      height: projected.bodyRect.height,
    };

    expect(anchors.center.x).toBe(viewportBody.x + viewportBody.width / 2);
    expect(getTargetAnchorForMode(anchors, "long")).toEqual({
      x: anchors.center.x,
      y: viewportBody.y + viewportBody.height + LONG_BODY_CLEARANCE_PX,
    });
    expect(getTargetAnchorForMode(anchors, "short")).toEqual({
      x: anchors.center.x,
      y: viewportBody.y - SHORT_BODY_CLEARANCE_PX,
    });
  });

  it("pins only the impact socket, leaving other frames free to travel", () => {
    const targetAnchor = { x: 320, y: 200 };
    const origin = resolveAttachedOrigin(definition, "short", targetAnchor, 2);

    expect(resolveFrameContactPoint(definition, "short", 4, origin, 2)).toEqual(
      targetAnchor,
    );
    expect(resolveFrameContactPoint(definition, "short", 2, origin, 2)).not.toEqual(
      targetAnchor,
    );
  });

  it.each([
    { label: "Toss", rightRoom: 41, expectedScale: 37 / 48 },
    { label: "Bithumb", rightRoom: 62, expectedScale: 58 / 48 },
  ])(
    "fits every LONG frame inside a compact $label price surface",
    ({ rightRoom, expectedScale }) => {
      const surfaceRect = { x: 100, y: 80, width: 900, height: 258 };
      const targetAnchor = { x: surfaceRect.x + surfaceRect.width - rightRoom, y: 180 };
      const scale = fitAttachedScaleWithinSurfaceBounds(
        definition,
        "long",
        "long",
        targetAnchor,
        1.5,
        surfaceRect,
      );
      const origin = resolveAttachedOrigin(definition, "long", targetAnchor, scale);

      expect(scale).toBeCloseTo(expectedScale);
      for (const frame of definition.animations.long.frames) {
        const rect = getFrameViewportRect(definition, frame, origin, scale);
        expect(rect.x).toBeGreaterThanOrEqual(
          surfaceRect.x + ATTACHED_SURFACE_EDGE_GAP_PX - 1e-9,
        );
        expect(rect.x + rect.width).toBeLessThanOrEqual(
          surfaceRect.x + surfaceRect.width - ATTACHED_SURFACE_EDGE_GAP_PX + 1e-9,
        );
      }
      expect(resolveFrameContactPoint(definition, "long", 4, origin, scale))
        .toEqual(targetAnchor);
    },
  );

  it("keeps the requested attached scale when the surface has ample room", () => {
    const requestedScale = 1.5;
    expect(fitAttachedScaleWithinSurfaceBounds(
      definition,
      "short",
      "short",
      { x: 500, y: 220 },
      requestedScale,
      { x: 100, y: 80, width: 900, height: 258 },
    )).toBe(requestedScale);
  });

  it("preserves visible IDLE size and contact when a 45px pane cannot contain it", () => {
    const surfaceRect = { x: 100, y: 80, width: 400, height: 45 };
    const targetAnchor = { x: 459, y: 120 };
    const scale = fitAttachedScaleWithinSurfaceBounds(
      definition,
      "long",
      "idle",
      targetAnchor,
      1.5,
      surfaceRect,
    );
    const origin = resolveAttachedOrigin(definition, "long", targetAnchor, scale);

    expect(scale).toBe(MIN_VISIBLE_ATTACHED_SCALE);
    expect(resolveFrameContactPoint(definition, "long", 4, origin, scale))
      .toEqual(targetAnchor);
    for (const frame of definition.animations.idle.frames) {
      const rect = getFrameViewportRect(definition, frame, origin, scale);
      expect(rect.x + rect.width).toBeLessThanOrEqual(
        surfaceRect.x + surfaceRect.width - ATTACHED_SURFACE_EDGE_GAP_PX + 1e-9,
      );
      // Minimum visibility deliberately wins over vertical containment here.
      expect(rect.y + rect.height).toBeGreaterThan(surfaceRect.y + surfaceRect.height);
    }
  });

  it("stays visible when an RSI resize leaves no safe right-side room", () => {
    const surfaceRect = { x: 100, y: 80, width: 400, height: 186 };
    const targetAnchor = {
      x: surfaceRect.x + surfaceRect.width - ATTACHED_SURFACE_EDGE_GAP_PX,
      y: 220,
    };

    expect(fitAttachedScaleWithinSurfaceBounds(
      definition,
      "long",
      "long",
      targetAnchor,
      1.5,
      surfaceRect,
    )).toBe(MIN_VISIBLE_ATTACHED_SCALE);
  });

  it("keeps LONG frames above Bithumb's RSI pane after the price pane shrinks", () => {
    const surfaceRect = { x: 100, y: 80, width: 856, height: 186 };
    const targetAnchor = { x: 700, y: 200 };
    const scale = fitAttachedScaleWithinSurfaceBounds(
      definition,
      "long",
      "long",
      targetAnchor,
      1.5,
      surfaceRect,
    );
    const origin = resolveAttachedOrigin(definition, "long", targetAnchor, scale);

    expect(scale).toBeCloseTo(62 / 92);
    for (const frame of definition.animations.long.frames) {
      const rect = getFrameViewportRect(definition, frame, origin, scale);
      expect(rect.y).toBeGreaterThanOrEqual(
        surfaceRect.y + ATTACHED_SURFACE_EDGE_GAP_PX - 1e-9,
      );
      expect(rect.y + rect.height).toBeLessThanOrEqual(
        surfaceRect.y + surfaceRect.height - ATTACHED_SURFACE_EDGE_GAP_PX + 1e-9,
      );
    }
    expect(resolveFrameContactPoint(definition, "long", 4, origin, scale))
      .toEqual(targetAnchor);
  });
});
