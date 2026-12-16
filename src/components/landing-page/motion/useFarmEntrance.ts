import { type RefObject, useLayoutEffect } from "react";
import { useLandingMotion } from "./LandingMotion";
import { observeOcclusion, observeScroll, scrollGeometry, verticalRoot } from "./motion-runtime";

const ENTRANCE_DURATION_MS = 2000;

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

/**
 * Shared visibility-gated entrance (2,000 ms, t^2 * (3 - 2t)) and optional scroll travel clock
 * for Farm & Market scenes. Works inside both window and nested editor preview scrollers.
 */
export function useFarmEntrance(
  sceneRef: RefObject<HTMLElement | null>,
  targetRef?: RefObject<HTMLElement | null>,
  options?: { scrollTravel?: boolean },
) {
  const { off, replay } = useLandingMotion();
  const scrollTravel = options?.scrollTravel === true;

  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const target = targetRef?.current ?? scene;

    const setPose = (u: number) => {
      scene.style.setProperty("--farm-u", u.toFixed(5));
    };

    if (off) {
      setPose(0);
      if (scrollTravel) scene.style.setProperty("--farm-travel", "0");
      return;
    }

    // Hold the opening pose while a sliver of the scene scrolls into view.
    setPose(1);
    const scroller = verticalRoot(scene);
    let seen = false;
    let occluded = false;
    let frame = 0;
    let startedAt = 0;
    let pausedAt = 0;

    const settle = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      pausedAt = 0;
      seen = true;
      setPose(0);
    };

    const tick = (now: number) => {
      if (occluded) {
        frame = 0;
        return;
      }
      const elapsed = Math.max(0, now - startedAt);
      const t = clamp01(elapsed / ENTRANCE_DURATION_MS);
      const u = 1 - t * t * (3 - 2 * t);
      setPose(u);
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = 0;
      }
    };

    const startEntrance = () => {
      if (seen) return;
      seen = true;
      setPose(1);
      startedAt = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const isNear = () => {
      if (document.hidden || occluded) return false;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const rootBounds =
        scroller === document.scrollingElement || scroller === document.documentElement
          ? { top: 0, bottom: window.innerHeight }
          : scroller.getBoundingClientRect();
      const header = scene.closest(".lp-storefront")?.querySelector<HTMLElement>(".lp-farm-header");
      const stickyOffset = header ? header.getBoundingClientRect().height : 0;
      const topBound = rootBounds.top + stickyOffset;
      const bottomBound = rootBounds.bottom;
      const availableHeight = Math.max(0, bottomBound - topBound);
      const overlap = Math.min(rect.bottom, bottomBound) - Math.max(rect.top, topBound);
      const threshold = Math.min(112, 0.3 * rect.height, 0.3 * availableHeight);
      return availableHeight > 0 && overlap >= threshold;
    };

    const evaluate = () => {
      if (scrollTravel) {
        const { top, size, viewport, position } = scrollGeometry(scene, scroller);
        const span = Math.max(1, size + viewport);
        const progress = clamp01((position - (top - viewport)) / span);
        const travel = clamp01((progress - 0.47) * 2);
        scene.style.setProperty("--farm-travel", travel.toFixed(5));
      }
      if (isNear()) {
        if (!seen) startEntrance();
      } else if (frame) {
        settle();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      const el = event.target;
      if (el instanceof HTMLElement && el !== scene && el.matches(":focus-visible")) {
        settle();
      }
    };

    const stopOcclusion = observeOcclusion(scene, (paused) => {
      if (paused === occluded) return;
      occluded = paused;
      if (paused && frame) {
        pausedAt = performance.now();
        cancelAnimationFrame(frame);
        frame = 0;
      } else if (!paused && seen && pausedAt) {
        startedAt += performance.now() - pausedAt;
        pausedAt = 0;
        frame = requestAnimationFrame(tick);
      } else if (!paused) {
        evaluate();
      }
    });

    const stopScroll = observeScroll(scene, scroller, evaluate);
    scene.addEventListener("focusin", onFocusIn);
    void replay;

    return () => {
      if (frame) cancelAnimationFrame(frame);
      stopScroll();
      stopOcclusion();
      scene.removeEventListener("focusin", onFocusIn);
      setPose(0);
      if (scrollTravel) scene.style.setProperty("--farm-travel", "0");
    };
  }, [sceneRef, targetRef, off, replay, scrollTravel]);
}
