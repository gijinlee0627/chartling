import { useEffect, useMemo, useRef, useState } from "react";
import {
  AnimationClock,
  type AnimationClockSnapshot,
  type AnimationMode,
  type CharacterDefinition
} from "../engine";

export function useAnimationClock(
  definition: CharacterDefinition,
  mode: AnimationMode,
  speed: number
): AnimationClockSnapshot {
  const initialMode = useRef(mode).current;
  const initialSpeed = useRef(speed).current;
  const clock = useMemo(
    () => new AnimationClock(definition, {
      initialMode,
      speed: initialSpeed,
      visible: !document.hidden
    }),
    [definition, initialMode, initialSpeed]
  );
  const [snapshot, setSnapshot] = useState(clock.current);
  const visibleSnapshot = useRef(clock.current);

  useEffect(() => {
    const next = clock.setMode(mode, performance.now());
    visibleSnapshot.current = next;
    setSnapshot(next);
  }, [clock, mode]);

  useEffect(() => {
    const next = clock.setSpeed(speed);
    visibleSnapshot.current = next;
    setSnapshot(next);
  }, [clock, speed]);

  useEffect(() => {
    let requestId = 0;

    const animate = (timestamp: number) => {
      const next = clock.tick(timestamp);
      const previous = visibleSnapshot.current;
      if (
        next.mode !== previous.mode
        || next.frameIndex !== previous.frameIndex
        || next.loopCount !== previous.loopCount
      ) {
        visibleSnapshot.current = next;
        setSnapshot(next);
      }
      requestId = requestAnimationFrame(animate);
    };

    const start = () => {
      if (!requestId && !document.hidden) requestId = requestAnimationFrame(animate);
    };

    const stop = () => {
      if (requestId) cancelAnimationFrame(requestId);
      requestId = 0;
    };

    const handleVisibility = () => {
      const next = clock.setVisible(!document.hidden, performance.now());
      visibleSnapshot.current = next;
      if (document.hidden) stop();
      else start();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    start();

    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [clock]);

  return snapshot;
}
