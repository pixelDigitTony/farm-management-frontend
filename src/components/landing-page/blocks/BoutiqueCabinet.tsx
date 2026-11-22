import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { LandingCatalogItem } from "@/types/landing-page";
import { BoutiqueHeading } from "../motion/BoutiqueHeading";
import { useLandingMotion } from "../motion/LandingMotion";
import { observeMotion, observeOcclusion } from "../motion/motion-runtime";

const browseDuration = 1600;
const slotSelector = ".lp-cabinet-slot";

function slotPose(node: HTMLElement) {
  const style = getComputedStyle(node);
  return {
    transform: style.transform,
    opacity: style.opacity,
    zIndex: style.zIndex,
    slot: Number(node.dataset.cabinetSlot),
  };
}

function rearPose(x: number, depth: number, offset: number): Keyframe {
  const transform = `translateX(calc(var(--cabinet-step) * ${x})) translateY(-24px) translateZ(${-100 * depth}px) rotateY(${-20 * x}deg) scale(.85)`;
  return { offset, transform, opacity: depth > 3 ? 0 : 0.8, zIndex: 2 };
}

export function BoutiqueCabinet({
  category,
  items,
  renderCard,
  selected,
  onSelect,
}: {
  category: string;
  items: LandingCatalogItem[];
  renderCard: (item: LandingCatalogItem) => React.ReactNode;
  selected?: string;
  onSelect: (productKey: string) => void;
}) {
  const { off } = useLandingMotion();
  const [interacted, setInteracted] = useState(false);
  const root = useRef<HTMLElement>(null);
  const touch = useRef<{ x: number; y: number; pointerId: number } | undefined>(undefined);
  const running = useRef(new Map<HTMLElement, Animation>());
  const pending = useRef<
    | {
        direction: number;
        adjacent: boolean;
        poses: Map<HTMLElement, ReturnType<typeof slotPose>>;
      }
    | undefined
  >(undefined);
  const titleId = useId();
  const index = Math.max(
    0,
    items.findIndex((item) => item.key === selected),
  );
  const item = items[index];
  useLayoutEffect(() => {
    const move = pending.current;
    pending.current = undefined;
    const tracks = running.current;
    for (const animation of tracks.values()) animation.cancel();
    tracks.clear();
    if (off || !move || !item?.key) return;
    for (const node of root.current?.querySelectorAll<HTMLElement>(slotSelector) ?? []) {
      const before = move.poses.get(node);
      if (!before) continue;
      const after = slotPose(node);
      if (before.transform === after.transform && before.opacity === after.opacity) continue;
      const frames: Keyframe[] = [
        { transform: before.transform, opacity: before.opacity, zIndex: before.zIndex },
      ];
      if (items.length === 2 && move.adjacent) {
        // With two products, give the back piece a return path so the pair never
        // passes through the front of the cabinet on the same track.
        if (before.slot === 0 && move.direction > 0)
          frames.push(rearPose(-0.95, 1.25, 0.42), rearPose(0, 2.7, 0.66));
        if (after.slot === 0 && move.direction < 0) frames.push(rearPose(-0.9, 2.4, 0.38));
      } else if (before.slot * after.slot < 0 && Math.abs(after.slot - before.slot) > 2) {
        // A product crossing the ends of a short shelf returns behind the others.
        frames.push(rearPose(0, 3.5, 0.5));
      }
      frames.push({ transform: after.transform, opacity: after.opacity, zIndex: after.zIndex });
      const track = node.animate(frames, {
        duration: browseDuration,
        easing: "cubic-bezier(.38,.02,.5,.98)",
      });
      tracks.set(node, track);
      track.onfinish = () => {
        if (tracks.get(node) === track) tracks.delete(node);
      };
    }
  }, [item?.key, items.length, off]);

  useEffect(() => {
    const node = root.current;
    if (!node || off) return;
    const tracks = running.current;
    const paused = new Set<Animation>();
    const stopOcclusion = observeOcclusion(node, (occluded) => {
      if (occluded)
        for (const animation of tracks.values()) {
          if (animation.playState === "running") {
            animation.pause();
            paused.add(animation);
          }
        }
      else {
        for (const animation of paused) if (animation.playState === "paused") animation.play();
        paused.clear();
      }
    });
    const stopVisibility = observeMotion(node, (visible) => {
      if (!visible) for (const animation of tracks.values()) animation.finish();
    });
    return () => {
      stopOcclusion();
      stopVisibility();
      for (const animation of tracks.values()) animation.cancel();
      tracks.clear();
    };
  }, [off]);
  const move = (next: number) => {
    const nextItem = items[(next + items.length) % items.length];
    if (!nextItem || nextItem === item) return;
    if (!off && typeof Element.prototype.animate === "function") {
      const nodes = Array.from(root.current?.querySelectorAll<HTMLElement>(slotSelector) ?? []);
      pending.current = {
        poses: new Map(nodes.map((node) => [node, slotPose(node)])),
        direction: Math.sign(next - index),
        adjacent: Math.abs(next - index) === 1,
      };
    }
    setInteracted(true);
    onSelect(nextItem.key);
  };
  if (!item) return null;
  return (
    <section
      className="lp-cabinet"
      ref={root}
      aria-labelledby={titleId}
      aria-roledescription="carousel"
      data-cabinet-category={category}
      data-cabinet-static={off || undefined}
    >
      <div className="lp-cabinet-heading">
        <BoutiqueHeading as="h3" id={titleId} data-lp-motion="heading">
          {category}
        </BoutiqueHeading>
        <span data-lp-motion="copy">
          {items.length} {items.length === 1 ? "piece" : "pieces"}
        </span>
      </div>
      <div data-lp-motion="surface" data-lp-motion-key={`cabinet:${category}`}>
        <fieldset
          className="lp-cabinet-stage"
          data-boutique-owned="cabinet"
          aria-label={
            items.length > 1
              ? `${category} product display. Use left and right arrow keys to browse.`
              : `${category} product display`
          }
          tabIndex={items.length > 1 ? 0 : undefined}
          onFocusCapture={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target.matches(":focus-visible") &&
              event.target.closest('[data-cabinet-active="true"]')
            ) {
              for (const animation of running.current.values()) animation.finish();
            }
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            const next =
              event.key === "ArrowRight"
                ? index + 1
                : event.key === "ArrowLeft"
                  ? index - 1
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : undefined;
            if (next !== undefined) {
              event.preventDefault();
              move(next);
            }
          }}
          onPointerDown={(event) => {
            if (
              event.pointerType === "mouse" ||
              !event.isPrimary ||
              (event.target as HTMLElement).closest("button,a,input,select")
            )
              return;
            touch.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
          }}
          onPointerUp={(event) => {
            const start = touch.current;
            if (!start || start.pointerId !== event.pointerId) return;
            touch.current = undefined;
            const dx = event.clientX - start.x,
              dy = event.clientY - start.y;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4)
              move(index + (dx < 0 ? 1 : -1));
          }}
          onPointerCancel={(event) => {
            if (touch.current?.pointerId === event.pointerId) touch.current = undefined;
          }}
        >
          <div className="lp-garment-cart">
            <div className="lp-garment-rail" aria-hidden="true" />
            <div className="lp-garment-base" aria-hidden="true" />
            <div className="lp-garment-upright left" aria-hidden="true" />
            <div className="lp-garment-upright right" aria-hidden="true" />
            <div className="lp-garment-caster left" aria-hidden="true">
              <i />
            </div>
            <div className="lp-garment-caster right" aria-hidden="true">
              <i />
            </div>
            <div className="lp-cabinet-display">
              {items.map((product, productIndex) => {
                let slot = (productIndex - index + items.length) % items.length;
                if (slot > items.length / 2) slot -= items.length;
                if (Math.abs(slot) > 3) return null;
                return (
                  <div
                    key={product.key}
                    className="lp-cabinet-slot"
                    data-cabinet-active={slot === 0}
                    data-cabinet-slot={slot}
                    inert={slot !== 0}
                    aria-hidden={slot !== 0 || undefined}
                    style={
                      {
                        "--cabinet-x": slot,
                        "--cabinet-depth": Math.abs(slot),
                        zIndex: 5 - Math.abs(slot),
                        opacity: Math.abs(slot) > 2 ? 0 : 1,
                      } as React.CSSProperties
                    }
                  >
                    <div className="lp-garment-hanger" aria-hidden="true" />
                    <div className="lp-garment-ticket">{renderCard(product)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </fieldset>
      </div>
      {items.length > 1 && (
        <div
          className="lp-cabinet-controls"
          data-lp-motion="action"
          data-lp-motion-key={`cabinet-controls:${category}`}
        >
          <button
            type="button"
            aria-label={`Previous product in ${category}`}
            onClick={() => move(index - 1)}
          >
            ← <span>Previous</span>
          </button>
          <span className="lp-cabinet-position" aria-hidden="true">
            {String(index + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}
          </span>
          <button
            type="button"
            aria-label={`Next product in ${category}`}
            onClick={() => move(index + 1)}
          >
            <span>Next</span> →
          </button>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {interacted ? `${category}: ${item.name}, ${index + 1} of ${items.length}` : ""}
      </p>
    </section>
  );
}
