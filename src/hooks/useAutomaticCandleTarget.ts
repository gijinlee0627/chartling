import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  CanvasCandleTargetProvider,
  type AutomaticCandleTargetSnapshot,
  type CanvasCandleTargetProviderOptions,
} from "../targeting/CanvasCandleTargetProvider";
import { SvgCandleTargetProvider } from "../targeting/SvgCandleTargetProvider";
import {
  chooseAutomaticCandleTarget,
  createFrameTargetControlEnvelope,
  FRAME_TARGET_STALE_AFTER_MS,
  isFrameTargetEnvelope,
  projectFrameTargetEnvelope,
  reconcileFrameTargetEnvelope,
  type ActiveFrameTargetEnvelope,
} from "../targeting/frameTargetBridge";

export interface UseAutomaticCandleTargetOptions
  extends CanvasCandleTargetProviderOptions {
  /** Stops all observation, canvas reads, and retention of transient detection data. */
  readonly enabled?: boolean;
}

/**
 * React facade for the low-frequency external chart trackers. Providers are
 * stable until an actual option changes, and only changed snapshots re-render.
 */
export function useAutomaticCandleTarget(
  options: UseAutomaticCandleTargetOptions = {},
): AutomaticCandleTargetSnapshot {
  const {
    enabled = true,
    overlayHost,
    scanIntervalMs,
    discoveryIntervalMs,
    notFoundScanIntervalMs,
    maxCandidateCanvases,
    maxReadPixels,
    detectorOptions,
    document: targetDocument,
  } = options;

  const provider = useMemo(
    () => new CanvasCandleTargetProvider({
      overlayHost,
      scanIntervalMs,
      discoveryIntervalMs,
      notFoundScanIntervalMs,
      maxCandidateCanvases,
      maxReadPixels,
      detectorOptions,
      document: targetDocument,
    }),
    [
      overlayHost,
      scanIntervalMs,
      discoveryIntervalMs,
      notFoundScanIntervalMs,
      maxCandidateCanvases,
      maxReadPixels,
      detectorOptions,
      targetDocument,
    ],
  );
  const svgProvider = useMemo(
    () => new SvgCandleTargetProvider({
      overlayHost,
      document: targetDocument,
    }),
    [overlayHost, targetDocument],
  );

  const [frameEnvelope, setFrameEnvelope] = useState<ActiveFrameTargetEnvelope | null>(null);
  const [, setFrameProjectionTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined" || window.top !== window) return;
    const handleFrameMessage = (event: MessageEvent<unknown>) => {
      if (!isFrameTargetEnvelope(event.data) || !event.source) return;
      const source = event.source as Window;
      const envelope = event.data;
      const now = performance.now();
      setFrameEnvelope((current) => reconcileFrameTargetEnvelope(
        current,
        envelope,
        source,
        document,
        window,
        now,
      ));
    };
    const handleViewportChange = () => setFrameProjectionTick((value) => value + 1);
    const expiryTimer = window.setInterval(() => {
      setFrameEnvelope((current) => (
        current
          && performance.now() - current.receivedAt > FRAME_TARGET_STALE_AFTER_MS
          ? null
          : current
      ));
    }, 500);
    window.addEventListener("message", handleFrameMessage);
    window.addEventListener("scroll", handleViewportChange, { capture: true, passive: true });
    window.addEventListener("resize", handleViewportChange, { passive: true });
    return () => {
      window.clearInterval(expiryTimer);
      window.removeEventListener("message", handleFrameMessage);
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("resize", handleViewportChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || window.top !== window) return;
    const postControl = () => {
      for (const frame of document.querySelectorAll("iframe")) {
        frame.contentWindow?.postMessage(createFrameTargetControlEnvelope(enabled), "*");
      }
    };
    postControl();
    const timer = window.setInterval(postControl, 1_000);
    return () => window.clearInterval(timer);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      provider.stop();
      svgProvider.stop();
      return;
    }
    provider.start();
    svgProvider.start();
    return () => {
      provider.stop();
      svgProvider.stop();
    };
  }, [enabled, provider, svgProvider]);

  useEffect(() => () => provider.dispose(), [provider]);
  useEffect(() => () => svgProvider.dispose(), [svgProvider]);

  const providerSnapshot = useSyncExternalStore(
    provider.subscribe,
    provider.getSnapshot,
    provider.getSnapshot,
  );
  const svgSnapshot = useSyncExternalStore(
    svgProvider.subscribe,
    svgProvider.getSnapshot,
    svgProvider.getSnapshot,
  );
  const frameSnapshot = enabled && frameEnvelope && typeof window !== "undefined"
    ? projectFrameTargetEnvelope(
      frameEnvelope.envelope,
      frameEnvelope.source,
      document,
      window,
    )
    : null;

  // A proven canvas wins, followed by a chart iframe. Toss' SVG card chart is
  // the final fallback so an unrelated card cannot displace an order chart.
  const canvasOrFrameSnapshot = chooseAutomaticCandleTarget(
    providerSnapshot,
    frameSnapshot,
    enabled,
  );
  return chooseAutomaticCandleTarget(
    canvasOrFrameSnapshot,
    svgSnapshot,
    enabled,
  );
}
