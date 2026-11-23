import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "../overlay/App";
import { startFrameTargetReporter } from "./frameTargetReporter";
import { installFrameCaptureResponder } from "../diagnostics/canvasCapture";
import styles from "../overlay/styles.css?inline";

const HOST_ID = "chartling-extension-root-v1";

function mountChartling(): void {
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-chartling-extension", "true");
  host.style.setProperty("position", "fixed", "important");
  host.style.setProperty("inset", "0", "important");
  host.style.setProperty("width", "100vw", "important");
  host.style.setProperty("height", "100vh", "important");
  host.style.setProperty("z-index", "2147483647", "important");
  host.style.setProperty("pointer-events", "none", "important");
  host.style.setProperty("display", "block", "important");
  host.style.setProperty("overflow", "hidden", "important");
  host.style.setProperty("contain", "layout style", "important");

  const shadowRoot = host.attachShadow({ mode: "open" });
  const styleElement = document.createElement("style");
  styleElement.textContent = styles;
  const reactMount = document.createElement("div");
  reactMount.setAttribute("data-chartling-mount", "true");

  shadowRoot.append(styleElement, reactMount);
  document.documentElement.append(host);

  createRoot(reactMount).render(
    <React.StrictMode>
      <App overlayHost={host} />
    </React.StrictMode>
  );
}

if (window.top === window) {
  mountChartling();
} else {
  startFrameTargetReporter();
  installFrameCaptureResponder();
}
