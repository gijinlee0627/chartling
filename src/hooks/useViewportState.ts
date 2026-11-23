import { useEffect, useState } from "react";

export interface ViewportState {
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
}

function readViewport(): ViewportState {
  return {
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    width: window.innerWidth,
    height: window.innerHeight
  };
}

export function useViewportState(): ViewportState {
  const [viewport, setViewport] = useState(readViewport);

  useEffect(() => {
    let frameRequest = 0;

    const scheduleRead = () => {
      if (frameRequest) return;
      frameRequest = requestAnimationFrame(() => {
        frameRequest = 0;
        setViewport((current) => {
          const next = readViewport();
          return current.scrollX === next.scrollX
            && current.scrollY === next.scrollY
            && current.width === next.width
            && current.height === next.height
            ? current
            : next;
        });
      });
    };

    window.addEventListener("scroll", scheduleRead, { capture: true, passive: true });
    window.addEventListener("resize", scheduleRead, { passive: true });
    window.visualViewport?.addEventListener("resize", scheduleRead, { passive: true });
    window.visualViewport?.addEventListener("scroll", scheduleRead, { passive: true });

    return () => {
      if (frameRequest) cancelAnimationFrame(frameRequest);
      window.removeEventListener("scroll", scheduleRead, true);
      window.removeEventListener("resize", scheduleRead);
      window.visualViewport?.removeEventListener("resize", scheduleRead);
      window.visualViewport?.removeEventListener("scroll", scheduleRead);
    };
  }, []);

  return viewport;
}
