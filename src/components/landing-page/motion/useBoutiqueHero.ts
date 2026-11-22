import { useEffect } from "react";
import { boutiqueEase, boutiqueNaturalRange } from "@/lib/landing-page/boutique-motion-profiles";
import { useLandingMotion } from "./LandingMotion";
import {
  observeMotion,
  observeOcclusion,
  observeScroll,
  scrollGeometry,
  verticalRoot,
} from "./motion-runtime";

export function useBoutiqueHero(
  ref: React.RefObject<HTMLDivElement | null>,
  identity: string,
  count: number,
) {
  const { off, small, strength, replay, played } = useLandingMotion();
  useEffect(() => {
    const node = ref.current;
    const stage = node?.querySelector<HTMLElement>(".lp-lookbook-stage");
    if (!node || !stage || off || !count || !Element.prototype.animate) return;
    const root = verticalRoot(node);
    const frames = Array.from(node.querySelectorAll<HTMLElement>("[data-boutique-frame]"));
    let animations: Animation[] = [],
      entry: Animation[] = [];
    let stopScroll: (() => void) | undefined;
    let geometryKey = "",
      entering = false,
      visible = false;
    let occluded = false;
    const stopOcclusion = observeOcclusion(node, (paused) => {
      occluded = paused;
      for (const animation of entry) {
        if (paused) animation.pause();
        else if (animation.playState === "paused") animation.play();
      }
    });
    const amplitude = strength === 1 ? 1 : 0.45;
    const key = `${identity}:lookbook:${replay}`;
    const fanX = (i: number) =>
      small
        ? (count === 1
            ? 27
            : count === 2
              ? [5, 49][i]
              : count === 3
                ? [0, 30, 60][i]
                : [5, 43, -10, 68][i])!
        : (count === 1
            ? 61
            : count === 2
              ? [52, 73][i]
              : count === 3
                ? [49, 64, 78][i]
                : [49, 59, 69, 77][i])!;
    const rotations = [-12, -4, 5, 12];
    const cancelEntry = () => {
      entering = false;
      for (const a of entry) a.cancel();
      entry = [];
    };
    function configure() {
      if (!node || !stage) return;
      const viewport = root.clientHeight;
      const pinned =
        !small &&
        !node.dataset.boutiqueFlow &&
        node.clientWidth >= 740 &&
        viewport >= 650 &&
        root === document.scrollingElement &&
        (node.querySelector<HTMLElement>(".lp-lookbook-copy")?.scrollHeight ?? 0) < viewport * 0.75;
      node.dataset.boutiquePin = String(pinned);
      node.style.setProperty(
        "--boutique-stage-height",
        `${pinned ? viewport : Math.max(small ? 680 : 620, Math.min(viewport, 900))}px`,
      );
      node.style.setProperty("--boutique-travel", `${pinned ? viewport * 1.6 * amplitude : 0}px`);
      // Reserve the hero's native scroll space even when entry starts at a lower anchor.
      // Artwork tracks are created only once the scene is actually visible.
      if (!visible) return;
      const w = stage.clientWidth,
        h =
          node.querySelector<HTMLElement>(".lp-lookbook-photos")?.clientHeight ??
          stage.clientHeight;
      const geometry = `${w}:${h}:${pinned}`;
      if (geometry === geometryKey) return;
      geometryKey = geometry;
      cancelEntry();
      for (const a of animations) a.cancel();
      animations = [];
      frames.forEach((frame, i) => {
        const fan = fanX(i),
          y = small ? 5 : 17,
          rotation = (rotations[i] ?? 0) * (small ? 0.6 : 1) * amplitude;
        frame.style.setProperty("--fan-x", `${fan}%`);
        frame.style.setProperty("--fan-y", `${y}%`);
        frame.style.setProperty("--fan-r", `${rotation}deg`);
        const spread = small
          ? fan + (count === 1 ? 0 : ([-5, 7, -6, 6][i] ?? 0))
          : count === 1
            ? 55
            : count === 2
              ? [10, 60][i]!
              : count === 3
                ? [2, 36, 70][i]!
                : 1 + 25 * i;
        const x = (((spread - fan) * w) / 100) * amplitude,
          dy = ((((small ? 2 : 7) - y) * h) / 100) * amplitude;
        const outer = count > 1 && (i === 0 || i === count - 1);
        const peel = outer ? (i === 0 ? -1 : 1) * w * (small ? 0.04 : 0.12) * amplitude : 0;
        const clip = small ? "inset(0 0 0 0)" : "inset(0 0 24.4% 0)";
        const poses = [
          { offset: 0, transform: `rotate(${rotation}deg)`, clipPath: clip },
          {
            offset: 0.42,
            transform: `translate(${x}px,${dy}px) rotate(0deg) scaleX(${small ? 1 : 0.96})`,
            clipPath: "inset(0 0 0 0)",
          },
          {
            offset: 0.58,
            transform: `translate(${x}px,${dy}px) rotate(0deg) scaleX(${small ? 1 : 0.96})`,
            clipPath: "inset(0 0 0 0)",
          },
          {
            offset: 1,
            transform: `translate(${x + peel}px,${dy}px) rotate(${Math.sign(peel) * (small ? 4 : 8)}deg) scale(${outer ? 0.96 : 0.9})`,
            clipPath: "inset(0 0 0 0)",
          },
        ];
        const animation = frame.animate(poses, { duration: 1000, fill: "both" });
        animation.pause();
        animation.currentTime = 0;
        animations.push(animation);
        const image = frame.querySelector<HTMLElement>("img");
        if (image) {
          const verticalCrop = ([-72, 48, -60, 84][i] ?? 0) * amplitude * (small ? 0.36 : 1);
          const cropZoom = Math.max(
            1.14,
            1 + (2 * Math.abs(verticalCrop) + 2) / Math.max(frame.clientHeight, 1),
          );
          const crop = image.animate(
            [
              { offset: 0, transform: "scale(1.14)" },
              { offset: 0.12, transform: "scale(1.14)" },
              { offset: 0.72, transform: `translateY(${verticalCrop}px) scale(${cropZoom})` },
              { offset: 1, transform: "scale(1.04)" },
            ],
            { duration: 1000, fill: "both" },
          );
          crop.pause();
          crop.currentTime = 0;
          animations.push(crop);
        }
        if (!played.has(key)) {
          const initialX = (small ? [-35, 12, 55, 90] : [-19, 25, 64, 94])[i] ?? 94;
          const initialY = (small ? [50, -24, 86, 17] : [52, -46, 72, -10])[i] ?? 72;
          const a = frame.animate(
            [
              {
                transform: `translate(${(((initialX - fan) * w) / 100) * amplitude}px,${(((initialY - y) * h) / 100) * amplitude}px) rotate(${[-28, 20, -18, 26][i] ?? 26}deg) scale(1.13)`,
                clipPath: clip,
              },
              { transform: `rotate(${rotation}deg)`, clipPath: clip },
            ],
            { duration: 2000, delay: i * 120, easing: boutiqueEase, fill: "backwards" },
          );
          entry.push(a);
        }
      });
      if (entry.length) {
        entering = true;
        played.add(key);
        let remaining = entry.length;
        for (const a of entry)
          a.onfinish = () => {
            if (--remaining === 0) {
              cancelEntry();
              update();
            }
          };
      }
    }
    function update() {
      if (!node || !visible || document.hidden || occluded) return;
      configure();
      const { top, viewport, limit, position } = scrollGeometry(node, root);
      const pinned = node.dataset.boutiquePin === "true";
      const range = pinned
        ? { start: top, end: Math.min(limit, top + 1.6 * viewport * amplitude) }
        : boutiqueNaturalRange(top, viewport, limit, 0.7 * amplitude);
      // The initial top-of-page composition holds until actual user scrolling begins.
      const p =
        range && range.end - range.start > 0.2 * viewport
          ? Math.min(1, Math.max(0, (position - range.start) / (range.end - range.start)))
          : 0;
      if (entering && position > Math.max(8, top + 8)) cancelEntry();
      if (entering) return;
      for (const animation of animations) animation.currentTime = p * 1000;
      node.style.setProperty("--boutique-progress", String(p));
    }
    configure();
    const stopVisibility = observeMotion(node, (isVisible) => {
      visible = isVisible;
      stopScroll?.();
      stopScroll = undefined;
      if (isVisible) stopScroll = observeScroll(node, root, update);
      else cancelEntry();
    });
    const settle = () => {
      cancelEntry();
    };
    node.addEventListener("focusin", settle);
    return () => {
      stopVisibility();
      stopOcclusion();
      stopScroll?.();
      cancelEntry();
      for (const a of animations) a.cancel();
      node.removeEventListener("focusin", settle);
      delete node.dataset.boutiquePin;
      for (const frame of frames)
        for (const property of ["--fan-x", "--fan-y", "--fan-r"])
          frame.style.removeProperty(property);
      for (const property of [
        "--boutique-stage-height",
        "--boutique-travel",
        "--boutique-progress",
      ])
        node.style.removeProperty(property);
    };
  }, [ref, identity, count, off, small, strength, replay, played]);
}
