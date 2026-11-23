import {
  CanvasCandleTargetProvider,
  type CanvasCandleTargetProviderOptions,
} from "../targeting/CanvasCandleTargetProvider";
import {
  createFrameTargetControlEnvelope,
  createFrameTargetEnvelope,
  isFrameTargetControlEnvelope,
  FRAME_TARGET_MESSAGE_TYPE,
} from "../targeting/frameTargetBridge";

// The parent expires iframe targets when their reporter goes silent. The
// provider deliberately suppresses unchanged snapshots, so send a lightweight
// heartbeat while active to keep a stable candle target alive.
const HEARTBEAT_INTERVAL_MS = 900;

/** Starts the chart-only reporter used inside an embedded chart iframe. */
export function startFrameTargetReporter(
  options: CanvasCandleTargetProviderOptions = {},
): () => void {
  const provider = new CanvasCandleTargetProvider({
    ...options,
    document,
  });
  let heartbeatTimer: number | null = null;
  const publish = () => {
    window.parent.postMessage(
      createFrameTargetEnvelope(provider.getSnapshot(), window),
      "*",
    );
  };
  const stopHeartbeat = () => {
    if (heartbeatTimer === null) return;
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  };
  const startHeartbeat = () => {
    if (heartbeatTimer !== null) return;
    heartbeatTimer = window.setInterval(publish, HEARTBEAT_INTERVAL_MS);
  };
  const unsubscribe = provider.subscribe(publish);
  const handleControlMessage = (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || !isFrameTargetControlEnvelope(event.data)) return;
    if (event.data.enabled) {
      provider.start();
      if (heartbeatTimer === null) {
        publish();
        startHeartbeat();
      }
    } else {
      stopHeartbeat();
      provider.stop();
      publish();
    }
  };
  const handlePageHide = () => {
    stopHeartbeat();
    provider.stop();
    publish();
  };

  window.addEventListener("message", handleControlMessage);
  window.addEventListener("pagehide", handlePageHide, { once: true });
  publish();
  provider.start();
  startHeartbeat();

  return () => {
    stopHeartbeat();
    window.removeEventListener("pagehide", handlePageHide);
    window.removeEventListener("message", handleControlMessage);
    unsubscribe();
    provider.dispose();
  };
}

export { FRAME_TARGET_MESSAGE_TYPE };
export { createFrameTargetControlEnvelope };
