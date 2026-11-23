import type {
  AnimationMode,
  CandleAnchors,
  CharacterDefinition,
  Point
} from "../types";
import { getTargetAnchorForMode } from "../targeting/attachment";

interface TargetGuideProps {
  anchors: CandleAnchors | null;
  mode: AnimationMode;
  debug: boolean;
  bodyRect?: ViewportBodyRect | null;
}

export interface ViewportBodyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function modeTarget(anchors: CandleAnchors, mode: AnimationMode): Point {
  // Attached IDLE deliberately parks with LONG at the body bottom. SHORT uses
  // the same bodyTop-derived clearance policy as the runtime placement.
  return getTargetAnchorForMode(anchors, mode === "short" ? "short" : "long");
}

export function TargetGuide({ anchors, mode, debug, bodyRect = null }: TargetGuideProps) {
  // The target guide is diagnostic UI. Keeping it behind DEBUG prevents the
  // yellow socket/crosshair from sitting on the chart during normal use.
  if (!anchors || !debug) return null;
  const target = modeTarget(anchors, mode);
  const top = Math.min(anchors.top.y, anchors.bottom.y);
  const height = Math.max(2, Math.abs(anchors.bottom.y - anchors.top.y));

  return (
    <div className="target-guide" aria-hidden="true">
      <div
        className="debug-candle-body-guide"
        style={bodyRect
          ? { left: bodyRect.x, top: bodyRect.y, width: bodyRect.width, height: bodyRect.height }
          : { left: anchors.center.x - 6, top, width: 12, height }}
      />
      <div className="debug-target-socket" style={{ left: target.x, top: target.y }} />
    </div>
  );
}

interface MarkerProps {
  point: Point;
  kind: string;
  label: string;
  labelOffset?: Point;
}

function Marker({ point, kind, label, labelOffset = { x: 8, y: -17 } }: MarkerProps) {
  return (
    <>
      <div className={`debug-marker ${kind}`} style={{ left: point.x, top: point.y }} />
      <div
        className="debug-label"
        style={{ left: point.x + labelOffset.x, top: point.y + labelOffset.y }}
      >
        {label} ({Math.round(point.x)}, {Math.round(point.y)})
      </div>
    </>
  );
}

interface DebugLayerProps {
  definition: CharacterDefinition;
  mode: AnimationMode;
  frameIndex: number;
  origin: Point;
  scale: number;
  candleAnchors: CandleAnchors | null;
  attached: boolean;
  /** Attached mode without a candle: the pet is hidden, not at `origin`. */
  waitingForCandle?: boolean;
  tracking?: {
    status: string;
    confidence: number;
    adapterName: string | null;
  };
}

export function DebugLayer({
  definition,
  mode,
  frameIndex,
  origin,
  scale,
  candleAnchors,
  attached,
  waitingForCandle = false,
  tracking
}: DebugLayerProps) {
  const animation = definition.animations[mode];
  const frame = animation.frames[frameIndex] ?? animation.frames[0];
  if (!frame) return null;

  const topLeft = {
    x: origin.x + frame.offset.x * scale,
    y: origin.y + frame.offset.y * scale
  };
  const frameWidth = definition.sprite.frameWidth * scale;
  const frameHeight = definition.sprite.frameHeight * scale;
  const toViewport = (point: Point): Point => ({
    x: origin.x + (point.x + frame.offset.x) * scale,
    y: origin.y + (point.y + frame.offset.y) * scale
  });
  const attachmentPoint = (attachmentMode: "long" | "short"): Point | null => {
    const contactAnimation = definition.animations[attachmentMode];
    const contactFrame = contactAnimation.frames[contactAnimation.attachmentFrame];
    const anchor = contactFrame?.anchors?.[
      attachmentMode === "long" ? "longContact" : "shortContact"
    ];
    if (!contactFrame || !anchor) return null;
    return {
      x: origin.x + (anchor.x + contactFrame.offset.x) * scale,
      y: origin.y + (anchor.y + contactFrame.offset.y) * scale
    };
  };
  const longPoint = frame.anchors?.longContact
    ? toViewport(frame.anchors.longContact)
    : attachmentPoint("long");
  const shortPoint = frame.anchors?.shortContact
    ? toViewport(frame.anchors.shortContact)
    : attachmentPoint("short");
  const attachmentFrame = "attachmentFrame" in animation ? animation.attachmentFrame : null;

  return (
    <div className="debug-layer" aria-hidden="true">
      {!waitingForCandle && (<>
      <div
        className="debug-box"
        style={{ left: topLeft.x, top: topLeft.y, width: frameWidth, height: frameHeight }}
      />
      <Marker point={origin} kind="is-origin" label="origin" />
      {longPoint && <Marker point={longPoint} kind="is-long" label="longContactAnchor" />}
      {shortPoint && (
        <Marker
          point={shortPoint}
          kind="is-short"
          label="shortContactAnchor"
          labelOffset={{ x: 8, y: 8 }}
        />
      )}
      </>)}
      {candleAnchors && (
        <>
          <Marker
            point={candleAnchors.top}
            kind="is-candle-top"
            label="candleTopAnchor"
            labelOffset={{ x: 12, y: -20 }}
          />
          <Marker
            point={candleAnchors.bottom}
            kind="is-candle-bottom"
            label="candleBottomAnchor"
            labelOffset={{ x: 12, y: 7 }}
          />
        </>
      )}
      <div className="debug-readout">
        <strong>CHARTLING DEBUG</strong><br />
        state: {mode.toUpperCase()}<br />
        frame: {frameIndex + 1}/{animation.frames.length}
        {attachmentFrame !== null ? ` · contact ${attachmentFrame + 1}` : ""}<br />
        origin: viewport({Math.round(origin.x)}, {Math.round(origin.y)})<br />
        scale: {scale.toFixed(2)}× · magnet: {attached ? "ON" : "OFF"}
        {waitingForCandle && (
          <>
            <br /><strong>NO CANDLE FOUND · pet hidden</strong>
          </>
        )}
        {tracking && (
          <>
            <br />auto: {tracking.status.toUpperCase()} · {Math.round(tracking.confidence * 100)}%
            <br />adapter: {tracking.adapterName ?? "NONE"}
          </>
        )}
      </div>
    </div>
  );
}

interface EffectLayerProps {
  definition: CharacterDefinition;
  mode: AnimationMode;
  frameIndex: number;
  contactPoint: Point | null;
}

export function EffectLayer({ definition, mode, frameIndex, contactPoint }: EffectLayerProps) {
  if (mode === "idle" || !contactPoint) return null;
  const animation = definition.animations[mode];
  if (frameIndex !== animation.attachmentFrame) return null;

  return (
    <div className="effect-layer" aria-hidden="true">
      <div
        className={`impact-burst is-${mode}`}
        style={{ left: contactPoint.x, top: contactPoint.y }}
      />
    </div>
  );
}
