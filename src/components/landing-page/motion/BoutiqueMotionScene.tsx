import { useEffect, useRef } from "react";
import { boutiqueNaturalRange } from "@/lib/landing-page/boutique-motion-profiles";
import { useLandingMotion } from "./LandingMotion";
import {
  observeMotion,
  observeOcclusion,
  observeScroll,
  scrollGeometry,
  verticalRoot,
} from "./motion-runtime";

function useLocalTrack(
  rootRef: React.RefObject<HTMLElement | null>,
  span: number,
  apply: (node: HTMLElement, progress: number, amount: number) => void,
) {
  const { off, small, strength } = useLandingMotion();
  const render = useRef(apply);
  render.current = apply;
  useEffect(() => {
    const node = rootRef.current;
    if (!node || off || node.closest("[data-boutique-owned]")) return;
    const anchor = node.parentElement ?? node,
      root = verticalRoot(anchor);
    let stopScroll: (() => void) | undefined;
    let paused = false;
    const stopOcclusion = observeOcclusion(node, (value) => {
      paused = value;
    });
    const stop = observeMotion(anchor, (visible) => {
      stopScroll?.();
      stopScroll = undefined;
      if (visible)
        stopScroll = observeScroll(anchor, root, () => {
          if (paused) return;
          const { top, viewport, limit, position } = scrollGeometry(anchor, root);
          const range = boutiqueNaturalRange(top, viewport, limit, span);
          const p = range
            ? Math.min(1, Math.max(0, (position - range.start) / (range.end - range.start)))
            : 1;
          render.current(node, p, (strength === 1 ? 1 : 0.45) * (small ? 0.55 : 1));
        });
    });
    return () => {
      stop();
      stopOcclusion();
      stopScroll?.();
      render.current(node, 1, 0);
    };
  }, [rootRef, span, off, small, strength]);
}

export function BoutiqueMedia({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLocalTrack(ref, 0.8, (node, p, amount) => {
    node.style.translate = `0 ${(1 - p) * 48 * amount}px`;
  });
  return (
    <span className="lp-boutique-media-clip">
      <span className="lp-boutique-media-shift" ref={ref}>
        {children}
      </span>
    </span>
  );
}

export function BoutiqueCollage({ images }: { images: React.ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useLocalTrack(ref, 0.9, (node, p, amount) => {
    const ease = p * p * (3 - 2 * p);
    for (const [i, frame] of Array.from(
      node.querySelectorAll<HTMLElement>(".lp-boutique-swatch"),
    ).entries()) {
      frame.style.translate = `${(1 - ease) * [-180, -60, 50, 160][i]! * amount}px ${(1 - ease) * [50, -40, 35, -50][i]! * amount}px`;
      frame.style.scale = String(1 + (1 - ease) * 0.55 * amount);
    }
  });
  if (!images.length) return null;
  return (
    <div className="lp-boutique-collage" ref={ref} aria-hidden="true">
      {images.slice(0, 4).map((image, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Four fixed decorative positions have no state and may reuse the same image.
        <div className={`lp-boutique-swatch lp-boutique-swatch-${index}`} key={index}>
          {image}
        </div>
      ))}
    </div>
  );
}
