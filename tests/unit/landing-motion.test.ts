import { describe, expect, it } from "vitest";
import {
  entranceDuration,
  motionIsStatic,
  motionPreset,
  scrollRange,
} from "@/lib/landing-page/motion-profiles";
import type { MotionSettings } from "@/types/landing-page";

const savedMotion: MotionSettings = {
  preset: "PARALLAX",
  durationMs: 450,
  intensity: "SUBTLE",
  mobile: "STATIC",
};

describe("landing motion profiles", () => {
  it("preserves explicit static preferences and handles unsupported historical presets", () => {
    expect(motionIsStatic(savedMotion, true)).toBe(true);
    expect(motionIsStatic(savedMotion, false)).toBe(false);
    expect(motionIsStatic({ ...savedMotion, preset: "NONE" }, false)).toBe(true);
    expect(motionPreset("HERO", savedMotion)).toBe("PARALLAX");
    expect(motionPreset("TEXT", savedMotion)).toBe("REVEAL");
    expect(entranceDuration(savedMotion.durationMs)).toBe(1000);
  });

  it("uses more travel for tall sections and falls back at unreachable endpoints", () => {
    const short = scrollRange(1200, 300, 800, 6000);
    const tall = scrollRange(1200, 1400, 800, 6000);
    expect(short).toEqual({ start: 480, end: 960 });
    expect(tall).toEqual({ start: 480, end: 1670 });
    expect(scrollRange(0, 200, 800, 4000)).toBeUndefined();
    expect(scrollRange(2900, 200, 800, 2000)).toBeUndefined();
  });
});
