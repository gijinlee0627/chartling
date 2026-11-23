import { useCallback, useEffect, useMemo, useState } from "react";
import { CharacterCanvas } from "../components/CharacterCanvas";
import { ControlPanel } from "../components/ControlPanel";
import {
  DebugLayer,
  EffectLayer,
  TargetGuide,
  type ViewportBodyRect
} from "../components/OverlayLayers";
import {
  fitAttachedScaleWithinSurfaceBounds,
  getCandleAnchors,
  getTargetAnchorForMode,
  resolveAttachedOrigin,
  resolveFrameContactPoint,
  type AnimationMode,
  type CandleAnchors,
  type CharacterDefinition,
  type LoadedCharacterPack,
  type Point
} from "../engine";
import { useAnimationClock } from "../hooks/useAnimationClock";
import { useAutomaticCandleTarget } from "../hooks/useAutomaticCandleTarget";
import { useCharacterPack } from "../hooks/useCharacterPack";
import { usePersistentSettings } from "../hooks/usePersistentSettings";
import { useViewportState } from "../hooks/useViewportState";
import type { CompanionSettings } from "../storage/settings";
import { captureAllFrames, downloadCapture } from "../diagnostics/canvasCapture";

interface AppProps {
  overlayHost: HTMLElement;
}

interface CompanionRuntimeProps {
  definition: CharacterDefinition;
  spriteImage: HTMLImageElement;
  settings: CompanionSettings;
  candleAnchors: CandleAnchors | null;
  bodyRect: ViewportBodyRect | null;
  surfaceRect: ViewportBodyRect | null;
  tracking: {
    status: string;
    confidence: number;
    adapterName: string | null;
  };
  onDragStart: (origin: Point) => void;
  onDrag: (origin: Point) => void;
}

function attachmentMode(mode: AnimationMode): "long" | "short" {
  return mode === "short" ? "short" : "long";
}

function CompanionRuntime({
  definition,
  spriteImage,
  settings,
  candleAnchors,
  bodyRect,
  surfaceRect,
  tracking,
  onDragStart,
  onDrag
}: CompanionRuntimeProps) {
  const animation = useAnimationClock(definition, settings.mode, settings.speed);
  const [hasLockedAttachedTarget, setHasLockedAttachedTarget] = useState(false);
  const socketMode = attachmentMode(settings.mode);
  const placement = useMemo(() => {
    if (!settings.attached || !candleAnchors) {
      return { origin: settings.freePosition, scale: settings.scale };
    }
    const targetAnchor = getTargetAnchorForMode(candleAnchors, socketMode);
    const scale = surfaceRect
      ? fitAttachedScaleWithinSurfaceBounds(
        definition,
        socketMode,
        settings.mode,
        targetAnchor,
        settings.scale,
        surfaceRect,
      )
      : settings.scale;
    return {
      origin: resolveAttachedOrigin(definition, socketMode, targetAnchor, scale),
      scale,
    };
  }, [
    candleAnchors,
    definition,
    settings.attached,
    settings.freePosition,
    settings.mode,
    settings.scale,
    socketMode,
    surfaceRect,
  ]);
  const { origin, scale: effectiveScale } = placement;

  const contactPoint = settings.mode === "idle"
    ? null
    : resolveFrameContactPoint(
      definition,
      settings.mode,
      animation.frameIndex,
      origin,
      effectiveScale
    );
  useEffect(() => {
    if (!settings.attached) {
      setHasLockedAttachedTarget(false);
    } else if (candleAnchors) {
      setHasLockedAttachedTarget(true);
    }
  }, [candleAnchors, settings.attached]);

  // Keep the character visible at its free position while Auto Follow performs
  // its first acquisition. After it has actually locked a candle, hide only a
  // subsequently stale placement until a valid rightmost candle returns.
  const hasResolvedPlacement = !settings.attached
    || Boolean(candleAnchors)
    || !hasLockedAttachedTarget;

  return (
    <>
      {(settings.characterVisible || settings.debug) && (
        <TargetGuide
          anchors={candleAnchors}
          mode={settings.mode}
          debug={settings.debug}
          bodyRect={bodyRect}
        />
      )}
      {settings.characterVisible && hasResolvedPlacement && (
        <>
          <EffectLayer
            definition={definition}
            mode={settings.mode}
            frameIndex={animation.frameIndex}
            contactPoint={contactPoint}
          />
          <CharacterCanvas
            definition={definition}
            spriteImage={spriteImage}
            frame={animation.frame}
            origin={origin}
            scale={effectiveScale}
            onDragStart={onDragStart}
            onDrag={onDrag}
          />
        </>
      )}
      {settings.debug && (
        <DebugLayer
          definition={definition}
          mode={settings.mode}
          frameIndex={animation.frameIndex}
          origin={origin}
          scale={effectiveScale}
          candleAnchors={candleAnchors}
          attached={settings.attached && Boolean(candleAnchors)}
          waitingForCandle={settings.attached && !candleAnchors}
          tracking={tracking}
        />
      )}
    </>
  );
}

export function App({ overlayHost }: AppProps) {
  const { settings, hydrated, updateSettings } = usePersistentSettings();
  const [characterReloadToken, setCharacterReloadToken] = useState(0);
  const character = useCharacterPack(settings.characterId, characterReloadToken);
  const viewport = useViewportState();
  const automaticTarget = useAutomaticCandleTarget({
    enabled: hydrated && settings.attached,
    overlayHost
  });
  const [captureState, setCaptureState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const runCapture = useCallback(() => {
    setCaptureState("busy");
    captureAllFrames(overlayHost, automaticTarget)
      .then((payload) => {
        downloadCapture(payload, overlayHost);
        setCaptureState("done");
      })
      .catch(() => setCaptureState("error"))
      .finally(() => window.setTimeout(() => setCaptureState("idle"), 2_500));
  }, [overlayHost, automaticTarget]);
  const candleAnchors = useMemo(
    () => automaticTarget.target
      ? getCandleAnchors(automaticTarget.target, {
        x: viewport.scrollX,
        y: viewport.scrollY
      })
      : null,
    [automaticTarget.target, viewport.scrollX, viewport.scrollY]
  );
  const viewportBodyRect = useMemo<ViewportBodyRect | null>(() => {
    if (!automaticTarget.bodyRect) return null;
    return {
      x: automaticTarget.bodyRect.x - viewport.scrollX,
      y: automaticTarget.bodyRect.y - viewport.scrollY,
      width: automaticTarget.bodyRect.width,
      height: automaticTarget.bodyRect.height
    };
  }, [automaticTarget.bodyRect, viewport.scrollX, viewport.scrollY]);
  const viewportSurfaceRect = useMemo<ViewportBodyRect | null>(() => {
    if (!automaticTarget.surfaceRect) return null;
    return {
      x: automaticTarget.surfaceRect.x - viewport.scrollX,
      y: automaticTarget.surfaceRect.y - viewport.scrollY,
      width: automaticTarget.surfaceRect.width,
      height: automaticTarget.surfaceRect.height,
    };
  }, [automaticTarget.surfaceRect, viewport.scrollX, viewport.scrollY]);

  const beginCharacterDrag = useCallback((origin: Point) => {
    updateSettings((current) => ({
      ...current,
      attached: false,
      freePosition: { x: origin.x, y: origin.y }
    }));
  }, [updateSettings]);

  const dragCharacter = useCallback((origin: Point) => {
    updateSettings({ freePosition: { x: origin.x, y: origin.y } });
  }, [updateSettings]);

  const selectCharacter = useCallback((characterId: CompanionSettings["characterId"]) => {
    if (characterId === settings.characterId) {
      setCharacterReloadToken((current) => current + 1);
      return;
    }
    updateSettings({ characterId });
  }, [settings.characterId, updateSettings]);

  const loadedPack: LoadedCharacterPack | null = character.pack;

  return (
    <div className="chartling-root" data-mode={settings.mode}>
      {!hydrated && <div className="loading-chip">CHARTLING // LOADING SETTINGS</div>}

      {loadedPack && character.spriteImage && (
        <CompanionRuntime
          key={character.loadedCharacterId ?? loadedPack.definition.id}
          definition={loadedPack.definition}
          spriteImage={character.spriteImage}
          settings={settings}
          candleAnchors={candleAnchors}
          bodyRect={viewportBodyRect}
          surfaceRect={viewportSurfaceRect}
          tracking={{
            status: automaticTarget.status,
            confidence: automaticTarget.confidence,
            adapterName: automaticTarget.adapterName
          }}
          onDragStart={beginCharacterDrag}
          onDrag={dragCharacter}
        />
      )}

      <ControlPanel
        settings={settings}
        hydrated={hydrated}
        hasTarget={Boolean(automaticTarget.target)}
        trackingStatus={automaticTarget.status}
        trackingConfidence={automaticTarget.confidence}
        trackingDirection={automaticTarget.direction}
        adapterName={automaticTarget.adapterName}
        characterLoading={character.loading}
        loadedCharacterId={character.loadedCharacterId}
        loadError={character.error}
        onCharacterChange={selectCharacter}
        onModeChange={(mode) => updateSettings({ mode })}
        onToggleAttachment={() => updateSettings({ attached: !settings.attached })}
        onToggleCharacter={() => updateSettings({ characterVisible: !settings.characterVisible })}
        onToggleDebug={() => updateSettings({ debug: !settings.debug })}
        onCapture={runCapture}
        captureState={captureState}
        onToggleCollapsed={() => updateSettings({ controllerCollapsed: !settings.controllerCollapsed })}
        onScaleChange={(scale) => updateSettings({ scale })}
        onSpeedChange={(speed) => updateSettings({ speed })}
        onPanelMove={(controllerPosition) => updateSettings({ controllerPosition })}
      />
    </div>
  );
}
