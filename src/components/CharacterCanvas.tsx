import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { AnimationFrameDefinition, CharacterDefinition, Point } from "../types";

interface CharacterCanvasProps {
  definition: CharacterDefinition;
  spriteImage: ImageBitmap;
  frame: AnimationFrameDefinition;
  origin: Point;
  scale: number;
  onDragStart: (origin: Point) => void;
  onDrag: (origin: Point) => void;
}

interface DragState {
  pointerId: number;
  startClient: Point;
  startOrigin: Point;
  previousUserSelect: string;
}

export function CharacterCanvas({
  definition,
  spriteImage,
  frame,
  origin,
  scale,
  onDragStart,
  onDrag
}: CharacterCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);
  const { frameWidth, frameHeight } = definition.sprite;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return;

    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, frameWidth, frameHeight);
    context.drawImage(
      spriteImage,
      frame.sprite.column * frameWidth,
      frame.sprite.row * frameHeight,
      frameWidth,
      frameHeight,
      0,
      0,
      frameWidth,
      frameHeight
    );
  }, [frame.sprite.column, frame.sprite.row, frameHeight, frameWidth, spriteImage]);

  useEffect(() => () => {
    const state = drag.current;
    if (state) document.documentElement.style.userSelect = state.previousUserSelect;
  }, []);

  const beginDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const previousUserSelect = document.documentElement.style.userSelect;
    document.documentElement.style.setProperty("user-select", "none", "important");
    drag.current = {
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      startOrigin: { ...origin },
      previousUserSelect
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
    setDragging(true);
    onDragStart(origin);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;

    const width = frameWidth * scale;
    const height = frameHeight * scale;
    const minimumVisible = Math.min(28, width / 2, height / 2);
    const minX = -width + minimumVisible;
    const minY = -height + minimumVisible;
    const maxX = window.innerWidth - minimumVisible;
    const maxY = window.innerHeight - minimumVisible;
    const next = {
      x: Math.round(Math.min(maxX, Math.max(minX, state.startOrigin.x + event.clientX - state.startClient.x))),
      y: Math.round(Math.min(maxY, Math.max(minY, state.startOrigin.y + event.clientY - state.startClient.y)))
    };
    onDrag(next);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    document.documentElement.style.userSelect = state.previousUserSelect;
    drag.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <canvas
      ref={canvasRef}
      className={`character-canvas${dragging ? " is-dragging" : ""}`}
      width={frameWidth}
      height={frameHeight}
      style={{
        // Attachment geometry is frequently half-pixel after DPR projection.
        // Preserve those CSS coordinates so the authored contact socket lands
        // on the candle center/edge instead of being independently rounded.
        left: origin.x + frame.offset.x * scale,
        top: origin.y + frame.offset.y * scale,
        width: frameWidth * scale,
        height: frameHeight * scale
      }}
      aria-label={`${definition.name} pixel companion. Drag to move and detach.`}
      role="img"
      onPointerDown={beginDrag}
      onPointerMove={moveDrag}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
