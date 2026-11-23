import defaultCharacterJson from "../../public/characters/default/character.json";
import { describe, expect, it } from "vitest";
import { parseCharacterDefinition } from "../characters";
import { AnimationClock } from "./AnimationClock";

const definition = parseCharacterDefinition(defaultCharacterJson);

describe("AnimationClock", () => {
  it("uses authored frame durations and switches mode immediately", () => {
    const clock = new AnimationClock(definition, { maxDeltaMs: 1_000 });

    expect(clock.tick(0).frameIndex).toBe(0);
    expect(clock.tick(180).frameIndex).toBe(1);

    const switched = clock.setMode("short", 180);
    expect(switched.mode).toBe("short");
    expect(switched.frameIndex).toBe(0);
    expect(switched.animationElapsedMs).toBe(0);

    expect(clock.tick(290).frameIndex).toBe(1);
  });

  it("applies playback speed and ignores hidden-tab time", () => {
    const clock = new AnimationClock(definition, {
      initialMode: "long",
      maxDeltaMs: 1_000,
    });

    clock.tick(0);
    clock.setSpeed(2);
    expect(clock.tick(50).animationElapsedMs).toBe(100);

    clock.setVisible(false, 50);
    expect(clock.tick(50_000).animationElapsedMs).toBe(100);

    clock.setVisible(true);
    expect(clock.tick(60_000).animationElapsedMs).toBe(100);
    expect(clock.tick(60_010).animationElapsedMs).toBe(120);
  });

  it("caps a foreground stall and tracks completed loops", () => {
    const clock = new AnimationClock(definition, {
      initialMode: "short",
      maxDeltaMs: 25,
    });

    clock.tick(0);
    expect(clock.tick(10_000).animationElapsedMs).toBe(25);

    const duration = clock.current.animationDurationMs;
    clock.reset(10_000);
    clock.setSpeed(duration / 10);
    const looped = clock.tick(10_010);
    expect(looped.loopCount).toBe(1);
    expect(looped.animationElapsedMs).toBe(0);
  });
});
