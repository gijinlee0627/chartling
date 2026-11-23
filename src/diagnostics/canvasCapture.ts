/**
 * User-triggered diagnostic capture.
 *
 * When DEBUG is on, the CAPTURE button records what the detector actually
 * sees: every visible canvas in the page and in its chart frames, with
 * compressed RGBA pixels, layout, structural role and the detector's result.
 * The file is saved locally only; nothing is sent anywhere. Its canvas
 * entries use the same `{ width, height, rgbaDeflateBase64 }` shape as the
 * regression fixtures, so a failing frame can be replayed directly in tests.
 */
import { detectLatestCandleBody, type BitmapRect } from "../targeting/canvasCandleDetector";
import {
  calculateReadCrop,
  classifyCanvasElement,
  collectOpenShadowCanvases,
  usesBinanceCanvasLayersForDocument,
  type AutomaticCandleTargetSnapshot,
} from "../targeting/CanvasCandleTargetProvider";

export const CAPTURE_REQUEST_TYPE = "chartling-capture-request-v1";
export const CAPTURE_RESPONSE_TYPE = "chartling-capture-response-v1";

const MIN_CAPTURE_WIDTH = 60;
const MIN_CAPTURE_HEIGHT = 30;
const MAX_CAPTURE_PIXELS = 4_000_000;

export interface CanvasDump {
  readonly index: number;
  readonly attributes: {
    readonly id: string;
    readonly className: string;
    readonly dataName: string | null;
    readonly ariaLabel: string | null;
    readonly ancestors: readonly string[];
  };
  readonly clientRect: { left: number; top: number; width: number; height: number };
  readonly bitmapWidth: number;
  readonly bitmapHeight: number;
  readonly classification: ReturnType<typeof classifyCanvasElement> | null;
  /** The region the live provider reads, in bitmap pixels. */
  readonly providerCrop: BitmapRect | null;
  /** Detection on the provider's region, in bitmap pixels. */
  readonly detection: {
    readonly bodyRect: BitmapRect;
    readonly confidence: number;
    readonly priceSeriesConfidence: number;
    readonly pitch: number;
    readonly direction: string;
  } | null;
  /** Visible part of the bitmap; pixels are a fixture-compatible crop. */
  readonly fixture: {
    readonly cropInBitmap: BitmapRect;
    readonly scale: number;
    readonly width: number;
    readonly height: number;
    readonly rgbaDeflateBase64: string;
  } | null;
  readonly error?: string;
}

export interface FrameDump {
  readonly host: string;
  readonly topLevel: boolean;
  /** Iframe rectangle in the top-level viewport, when this is a frame. */
  readonly frameRect: { left: number; top: number; width: number; height: number } | null;
  readonly devicePixelRatio: number;
  readonly viewport: { width: number; height: number };
  readonly canvases: readonly CanvasDump[];
}

export interface CapturePayload {
  readonly format: "chartling-capture";
  readonly version: 1;
  readonly capturedAt: string;
  readonly userAgent: string;
  readonly snapshot: AutomaticCandleTargetSnapshot;
  readonly frames: readonly FrameDump[];
}

/** Captures every visible canvas of one document. */
export async function captureDocumentCanvases(
  targetDocument: Document,
  overlayHost: HTMLElement | null,
  topLevel: boolean,
): Promise<FrameDump> {
  const targetWindow = targetDocument.defaultView ?? window;
  const usesBinance = usesBinanceCanvasLayersForDocument(targetDocument);
  const canvases: CanvasDump[] = [];
  let index = 0;
  for (const canvas of collectOpenShadowCanvases(targetDocument)) {
    if (overlayHost && (overlayHost.contains(canvas) || canvas.getRootNode() === overlayHost.shadowRoot)) {
      continue;
    }
    const rect = canvas.getBoundingClientRect();
    const visibleWidth = Math.min(rect.right, targetWindow.innerWidth) - Math.max(rect.left, 0);
    const visibleHeight = Math.min(rect.bottom, targetWindow.innerHeight) - Math.max(rect.top, 0);
    if (
      canvas.width <= 0
      || canvas.height <= 0
      || visibleWidth < MIN_CAPTURE_WIDTH
      || visibleHeight < MIN_CAPTURE_HEIGHT
    ) continue;
    canvases.push(await dumpCanvas(canvas, index, targetDocument, usesBinance));
    index += 1;
  }
  return {
    host: targetDocument.location?.hostname ?? "",
    topLevel,
    frameRect: null,
    devicePixelRatio: targetWindow.devicePixelRatio,
    viewport: { width: targetWindow.innerWidth, height: targetWindow.innerHeight },
    canvases,
  };
}

async function dumpCanvas(
  canvas: HTMLCanvasElement,
  index: number,
  targetDocument: Document,
  usesBinance: boolean,
): Promise<CanvasDump> {
  const targetWindow = targetDocument.defaultView ?? window;
  const rect = canvas.getBoundingClientRect();
  const ancestors: string[] = [];
  for (let element = canvas.parentElement, depth = 0; element && depth < 4; depth += 1) {
    ancestors.push(`${element.tagName.toLowerCase()}#${element.id}.${typeof element.className === "string" ? element.className : ""}`);
    element = element.parentElement;
  }
  const base = {
    index,
    attributes: {
      id: canvas.id,
      className: typeof canvas.className === "string" ? canvas.className : "",
      dataName: canvas.getAttribute("data-name"),
      ariaLabel: canvas.getAttribute("aria-label"),
      ancestors,
    },
    clientRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    bitmapWidth: canvas.width,
    bitmapHeight: canvas.height,
  };
  try {
    const classification = classifyCanvasElement(canvas, usesBinance);
    const visible = visibleBitmapRect(canvas, rect, targetWindow.innerWidth, targetWindow.innerHeight);
    const providerCrop = calculateReadCrop(
      canvas.width,
      canvas.height,
      rect,
      targetWindow.innerWidth,
      targetWindow.innerHeight,
    );
    if (!visible) {
      return { ...base, classification, providerCrop, detection: null, fixture: null };
    }
    const scale = Math.min(1, Math.sqrt(MAX_CAPTURE_PIXELS / (visible.width * visible.height)));
    const width = Math.max(1, Math.round(visible.width * scale));
    const height = Math.max(1, Math.round(visible.height * scale));
    const scratch = targetDocument.createElement("canvas");
    scratch.width = width;
    scratch.height = height;
    const context = scratch.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("2D context unavailable");
    context.imageSmoothingEnabled = false;
    context.drawImage(canvas, visible.x, visible.y, visible.width, visible.height, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);

    let detection: CanvasDump["detection"] = null;
    if (providerCrop && scale === 1) {
      // Replay the provider's exact region out of the captured pixels.
      const offsetX = providerCrop.x - visible.x;
      const offsetY = providerCrop.y - visible.y;
      const cropData = new Uint8ClampedArray(providerCrop.width * providerCrop.height * 4);
      for (let y = 0; y < providerCrop.height; y += 1) {
        const from = ((offsetY + y) * width + offsetX) * 4;
        cropData.set(imageData.data.subarray(from, from + providerCrop.width * 4), y * providerCrop.width * 4);
      }
      const result = detectLatestCandleBody(
        { width: providerCrop.width, height: providerCrop.height, data: cropData },
        {
          devicePixelRatio: canvas.width / rect.width,
          trustedPriceCanvas: classification.isPriceLayer,
        },
      );
      if (result) {
        detection = {
          bodyRect: {
            x: providerCrop.x + result.bodyRect.x,
            y: providerCrop.y + result.bodyRect.y,
            width: result.bodyRect.width,
            height: result.bodyRect.height,
          },
          confidence: result.confidence,
          priceSeriesConfidence: result.priceSeriesConfidence,
          pitch: result.pitch,
          direction: result.direction,
        };
      }
    }
    return {
      ...base,
      classification,
      providerCrop,
      detection,
      fixture: {
        cropInBitmap: visible,
        scale,
        width,
        height,
        rgbaDeflateBase64: await deflateToBase64(imageData.data),
      },
    };
  } catch (error) {
    return {
      ...base,
      classification: null,
      providerCrop: null,
      detection: null,
      fixture: null,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    };
  }
}

function visibleBitmapRect(
  canvas: HTMLCanvasElement,
  rect: DOMRect,
  viewportWidth: number,
  viewportHeight: number,
): BitmapRect | null {
  const left = Math.max(rect.left, 0);
  const top = Math.max(rect.top, 0);
  const right = Math.min(rect.right, viewportWidth);
  const bottom = Math.min(rect.bottom, viewportHeight);
  if (right <= left || bottom <= top) return null;
  const x0 = Math.max(0, Math.floor(((left - rect.left) / rect.width) * canvas.width));
  const y0 = Math.max(0, Math.floor(((top - rect.top) / rect.height) * canvas.height));
  const x1 = Math.min(canvas.width, Math.ceil(((right - rect.left) / rect.width) * canvas.width));
  const y1 = Math.min(canvas.height, Math.ceil(((bottom - rect.top) / rect.height) * canvas.height));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** zlib-wrapped deflate, matching Node's `inflateSync` used by the tests. */
async function deflateToBase64(data: Uint8ClampedArray): Promise<string> {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new CompressionStream("deflate"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Inside a chart frame: answer capture requests from the parent page. */
export function installFrameCaptureResponder(): () => void {
  const handle = (event: MessageEvent<unknown>) => {
    const data = event.data as { type?: unknown; id?: unknown } | null;
    if (event.source !== window.parent || !data || data.type !== CAPTURE_REQUEST_TYPE) return;
    void captureDocumentCanvases(document, null, false).then((frame) => {
      window.parent.postMessage({ type: CAPTURE_RESPONSE_TYPE, id: data.id, frame }, "*");
    });
  };
  window.addEventListener("message", handle);
  return () => window.removeEventListener("message", handle);
}

/** In the top-level page: capture this document plus every responding frame. */
export async function captureAllFrames(
  overlayHost: HTMLElement,
  snapshot: AutomaticCandleTargetSnapshot,
  timeoutMs = 2_500,
): Promise<CapturePayload> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const iframes = [...document.querySelectorAll("iframe")];
  const frames: FrameDump[] = [];
  const pending = new Promise<void>((resolve) => {
    let remaining = iframes.filter((frame) => frame.contentWindow).length;
    const timer = window.setTimeout(finish, timeoutMs);
    function finish() {
      window.clearTimeout(timer);
      window.removeEventListener("message", handle);
      resolve();
    }
    function handle(event: MessageEvent<unknown>) {
      const data = event.data as { type?: unknown; id?: unknown; frame?: FrameDump } | null;
      if (!data || data.type !== CAPTURE_RESPONSE_TYPE || data.id !== id || !data.frame) return;
      const iframe = iframes.find((frame) => frame.contentWindow === event.source);
      if (!iframe) return;
      const rect = iframe.getBoundingClientRect();
      frames.push({
        ...data.frame,
        frameRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      });
      remaining -= 1;
      if (remaining <= 0) finish();
    }
    window.addEventListener("message", handle);
    if (remaining === 0) finish();
    for (const frame of iframes) frame.contentWindow?.postMessage({ type: CAPTURE_REQUEST_TYPE, id }, "*");
  });
  const top = await captureDocumentCanvases(document, overlayHost, true);
  await pending;
  return {
    format: "chartling-capture",
    version: 1,
    capturedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    snapshot,
    frames: [top, ...frames],
  };
}

/** Saves the capture as a local JSON file. */
export function downloadCapture(payload: CapturePayload, container: Node): void {
  const host = payload.frames[0]?.host.replace(/[^a-z0-9.-]/gi, "_") || "page";
  const stamp = payload.capturedAt.replace(/[:.]/g, "-");
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `chartling-capture-${host}-${stamp}.json`;
  container.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
