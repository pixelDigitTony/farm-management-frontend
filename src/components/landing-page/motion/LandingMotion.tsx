import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  boutiqueEase,
  boutiqueFrames,
  boutiqueNaturalRange,
  boutiqueScenes,
} from "@/lib/landing-page/boutique-motion-profiles";
import {
  entranceDuration,
  type MotionOwner,
  type MotionRole,
  motionIsStatic,
  motionPreset,
  motionRoles,
  scrollRange,
} from "@/lib/landing-page/motion-profiles";
import type { MotionSettings } from "@/types/landing-page";
import {
  observeMotion,
  observeOcclusion,
  observeScroll,
  scrollGeometry,
  verticalRoot,
} from "./motion-runtime";

export type RenderMode = "EDIT" | "PREVIEW" | "PUBLIC";

const Context = createContext({
  mode: "PUBLIC" as RenderMode,
  off: true,
  small: false,
  strength: 1,
  style: "STANDARD",
  replay: 0,
  played: new Set<string>(),
});
const SectionContext = createContext<MotionSettings | undefined>(undefined);
const BlockContext = createContext<{ owner: MotionOwner; settings?: MotionSettings }>({
  owner: "SECTION",
});

export function LandingMotionProvider({
  mode = "PUBLIC",
  level,
  style = "STANDARD",
  replay = 0,
  children,
}: {
  mode?: RenderMode;
  level?: string;
  style?: string;
  replay?: number;
  children: React.ReactNode;
}) {
  const [preferences, setPreferences] = useState(() => ({
    small: Boolean(globalThis.matchMedia?.("(max-width:767px)").matches),
    reduced: Boolean(globalThis.matchMedia?.("(prefers-reduced-motion:reduce)").matches),
  }));
  const history = useRef({ replay, played: new Set<string>() });
  if (history.current.replay !== replay) history.current = { replay, played: new Set() };
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mobile = matchMedia("(max-width:767px)");
    const reduce = matchMedia("(prefers-reduced-motion:reduce)");
    const update = () => setPreferences({ small: mobile.matches, reduced: reduce.matches });
    mobile.addEventListener("change", update);
    reduce.addEventListener("change", update);
    return () => {
      mobile.removeEventListener("change", update);
      reduce.removeEventListener("change", update);
    };
  }, []);
  return (
    <Context.Provider
      value={{
        mode,
        off: mode === "EDIT" || level === "OFF" || preferences.reduced,
        small: preferences.small,
        strength: level === "EXPRESSIVE" ? 1 : 0.8,
        style,
        replay,
        played: history.current.played,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useLandingMotion() {
  const context = useContext(Context);
  const section = useContext(SectionContext);
  const block = useContext(BlockContext);
  return {
    ...context,
    boutique: context.style === "BOUTIQUE_LOOKBOOK" && !section && !block.settings,
    farmMarket: context.style === "FARM_MARKET",
    owner: block.owner,
    off:
      context.off ||
      motionIsStatic(section, context.small) ||
      motionIsStatic(block.settings, context.small),
    preset: motionPreset(block.owner, block.settings),
  };
}

export function MotionSection({
  settings,
  children,
}: {
  settings?: MotionSettings;
  children: React.ReactNode;
}) {
  return <SectionContext.Provider value={settings}>{children}</SectionContext.Provider>;
}

function keyframes(role: MotionRole, strength: number, small: boolean, crop: boolean): Keyframe[] {
  if (role === "section") {
    return [
      { scale: "0.15 1", opacity: 0.46 },
      { scale: "1 1", opacity: 0.65 },
    ];
  }
  if (role === "status") {
    return [
      { outline: "1px solid currentColor", outlineOffset: "0px" },
      { outline: "1px solid transparent", outlineOffset: "8px" },
    ];
  }
  if (role === "portal") {
    return [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }];
  }
  if (role === "media" || role === "heroMedia") {
    const inset = (small ? 11 : 17) * strength;
    return crop
      ? [{ clipPath: `inset(0 ${inset}% 0 0)` }, { clipPath: "inset(0 0% 0 0)" }]
      : [{ scale: small ? "1.04" : "1.06" }, { scale: "1" }];
  }
  const travel = motionRoles[role].travel * strength * (small ? 0.68 : 1);
  return [
    { translate: `0 ${travel}px`, opacity: 0.86 },
    { translate: "0 0", opacity: 1 },
  ];
}

type ActiveTarget = {
  dispose: () => void;
  settle: () => void;
  ready: () => void;
  pause: (value: boolean) => void;
};

/**
 * Observe explicitly marked content in this scope. Keep the existing DOM layout and mark the
 * actual visual parts so the effect doesn't introduce containing blocks around sticky content.
 */
export function useMotionScope(scopeRef: React.RefObject<HTMLElement | null>, identity?: string) {
  const { off, small, strength, preset, replay, played, boutique, owner } = useLandingMotion();
  const section = useContext(SectionContext);
  const { settings } = useContext(BlockContext);
  const duration = settings?.durationMs ?? section?.durationMs;
  const stagger = settings?.staggerMs ?? section?.staggerMs ?? (boutique ? 120 : 80);
  const playback = settings?.playback ?? section?.playback;
  const intensity = (settings?.intensity ?? section?.intensity) === "STANDARD" ? 1 : 0.85;
  const history = useRef({ replay, seen: new WeakSet<HTMLElement>() });
  if (history.current.replay !== replay) history.current = { replay, seen: new WeakSet() };

  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope || off || typeof Element.prototype.animate !== "function") return;
    const targets = new Map<HTMLElement, ActiveTarget>();
    let occluded = false;
    const stopOcclusion = observeOcclusion(scope, (paused) => {
      occluded = paused;
      for (const target of targets.values()) target.pause(paused);
    });
    const { seen } = history.current;

    function register(element: HTMLElement) {
      if (element.closest("[data-boutique-owned], [data-farm-owned]")) return;
      const role = element.dataset.lpMotion as MotionRole;
      if (!Object.hasOwn(motionRoles, role)) return;
      if (boutique && role === "action" && element.querySelector('[data-lp-motion="surface"]'))
        return;
      const profile = motionRoles[role];
      const item = element.closest<HTMLElement>("[data-lp-motion-key]");
      const itemKey = item?.dataset.lpMotionKey;
      const partIndex =
        item && item !== element
          ? Array.from(item.querySelectorAll(`[data-lp-motion="${role}"]`)).indexOf(element)
          : -1;
      const key = identity && itemKey ? `${identity}:${itemKey}:${role}:${partIndex}` : undefined;
      const media = role === "media" || role === "heroMedia";
      const scrollDriven =
        (boutique && (role === "field" || (owner === "TESTIMONIALS" && role === "card"))) ||
        role === "portal" ||
        ((media || role === "section") &&
          (playback === "SCROLL" || (media && preset === "PARALLAX")));
      const ordinal = Array.from(scope!.querySelectorAll(`[data-lp-motion="${role}"]`)).indexOf(
        element,
      );
      const portal = scope!.hasAttribute("data-lp-dialog-motion");
      const frames = boutique
        ? boutiqueFrames(portal ? "SECTION" : owner, role, ordinal, small, strength)
        : keyframes(role, strength * intensity, small, scrollDriven || preset === "IMAGE_REVEAL");
      const motionDuration = boutique
        ? role === "heading"
          ? 1600
          : role === "card"
            ? 1800
            : profile.duration
        : entranceDuration(duration ?? profile.duration);
      let animation: Animation | undefined;
      let stopScroll: (() => void) | undefined;
      let stopVisibility: (() => void) | undefined;
      let settled = false;
      let suspended = false;
      let entryIndex: number | undefined;
      const stop = () => {
        stopScroll?.();
        stopScroll = undefined;
        animation?.cancel();
        animation = undefined;
      };
      const remember = () => {
        seen.add(element);
        if (key) played.add(key);
      };
      const settle = () => {
        settled = true;
        remember();
        stop();
        stopVisibility?.();
      };
      function timed(index: number) {
        if (seen.has(element) || (key && played.has(key))) return;
        remember();
        const groupOrder = role === "card" || media ? index : profile.order;
        animation = element.animate(frames, {
          duration: motionDuration,
          delay: boutique && role === "actionLabel" ? 480 : Math.min(360, stagger * groupOrder),
          easing: boutique ? boutiqueEase : "cubic-bezier(.28,.46,.56,.94)",
          fill: "backwards",
        });
        if (occluded) {
          animation.pause();
          suspended = true;
        }
        animation.onfinish = () => {
          animation?.cancel();
          animation = undefined;
          if (!scrollDriven) stopVisibility?.();
        };
      }

      const startScroll = (index: number) => {
        const anchor =
          boutique && (role === "field" || (owner === "TESTIMONIALS" && role === "card"))
            ? scope!
            : role === "section"
              ? (element.closest<HTMLElement>("[data-lp-motion-section]") ?? element)
              : element;
        const root = verticalRoot(anchor);
        stopScroll = observeScroll(anchor, root, () => {
          if (document.hidden || occluded) return;
          const { top, size, viewport, limit, position } = scrollGeometry(anchor, root);
          const range = boutique
            ? boutiqueNaturalRange(
                top,
                viewport,
                limit,
                owner === "FOOTER" ? 0.5 : owner === "TESTIMONIALS" ? 0.8 : 0.75,
              )
            : scrollRange(top, size, viewport, limit);
          if (!range) {
            timed(index);
            return;
          }
          if (!animation) {
            animation = element.animate(frames, { duration: 1000, fill: "both" });
            animation.pause();
          }
          animation.currentTime =
            1000 * Math.min(1, Math.max(0, (position - range.start) / (range.end - range.start)));
        });
      };
      const ready = () => {
        if (
          settled ||
          entryIndex === undefined ||
          (media && element.dataset.imageState && element.dataset.imageState !== "ready")
        )
          return;
        if (element.contains(element.ownerDocument.activeElement)) {
          settle();
          return;
        }
        if (scrollDriven) {
          if (!stopScroll) startScroll(entryIndex);
        } else {
          timed(entryIndex);
          if (!animation) stopVisibility?.();
        }
      };
      stopVisibility = observeMotion(element, (visible, index) => {
        entryIndex = visible ? index : undefined;
        if (!visible) {
          stop();
          if (!scrollDriven && seen.has(element)) stopVisibility?.();
        } else ready();
      });
      targets.set(element, {
        pause: (value) => {
          if (value && animation?.playState === "running") {
            animation.pause();
            suspended = true;
          } else if (!value && suspended) {
            animation?.play();
            suspended = false;
          }
        },
        settle,
        ready,
        dispose: () => {
          stopVisibility?.();
          stop();
        },
      });
    }

    const refresh = () => {
      for (const [element, target] of targets) {
        if (!scope?.contains(element)) {
          target.dispose();
          targets.delete(element);
        }
      }
      const marked = scope?.querySelectorAll<HTMLElement>("[data-lp-motion]") ?? [];
      for (const element of marked) {
        if (element.closest("[data-lp-motion-scope]") === scope && !targets.has(element))
          register(element);
      }
    };
    const interact = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      if (
        event.type === "pointerover" &&
        (!(event.target instanceof Element) ||
          !event.target.closest("a, button, input, select, textarea, summary, [role='button']"))
      )
        return;
      for (const [element, target] of targets) {
        if (
          element.contains(event.target) ||
          (boutique && element.parentElement?.closest("a,button")?.contains(event.target))
        )
          target.settle();
      }
    };
    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.type === "childList")) refresh();
      for (const record of records) {
        if (record.type === "attributes") targets.get(record.target as HTMLElement)?.ready();
      }
    });
    observer.observe(scope, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-image-state"],
    });
    scope.addEventListener("focusin", interact);
    scope.addEventListener("pointerover", interact);
    scope.addEventListener("pointerdown", interact, true);
    refresh();
    return () => {
      observer.disconnect();
      stopOcclusion();
      scope.removeEventListener("focusin", interact);
      scope.removeEventListener("pointerover", interact);
      scope.removeEventListener("pointerdown", interact, true);
      for (const target of targets.values()) target.dispose();
    };
  }, [
    scopeRef,
    identity,
    off,
    small,
    strength,
    preset,
    played,
    duration,
    stagger,
    playback,
    intensity,
    boutique,
    owner,
  ]);
}

function MotionTargets({
  children,
  identity,
  cue = false,
}: {
  children?: React.ReactNode;
  identity?: string;
  cue?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { boutique, farmMarket, owner } = useLandingMotion();
  useMotionScope(root, identity);
  if (cue && (boutique || farmMarket)) return null;
  return (
    <div
      ref={root}
      data-lp-motion-scope=""
      data-boutique-scene={boutique ? boutiqueScenes[owner] : undefined}
      className={cue ? "lp-section-cue-scope" : boutique ? "lp-boutique-scene" : undefined}
    >
      {boutique && ["FEATURES", "CONTACT", "FOOTER", "TEXT", "FAQ"].includes(owner) && (
        <span aria-hidden="true" className="lp-boutique-field" data-lp-motion="field" />
      )}
      {boutique && owner === "TESTIMONIALS" && (
        <span aria-hidden="true" className="lp-boutique-quote" data-lp-motion="icon">
          “
        </span>
      )}
      {cue ? (
        <span
          aria-hidden="true"
          className="lp-section-cue"
          data-lp-motion="section"
          data-lp-motion-key="cue"
        />
      ) : (
        children
      )}
    </div>
  );
}

export function MotionBlock({
  settings,
  owner = "SECTION",
  identity,
  children,
  cue,
}: {
  settings?: MotionSettings;
  owner?: MotionOwner;
  identity?: string;
  children?: React.ReactNode;
  cue?: boolean;
}) {
  return (
    <BlockContext.Provider value={{ owner, settings }}>
      <MotionTargets identity={identity} cue={cue}>
        {children}
      </MotionTargets>
    </BlockContext.Provider>
  );
}

export function DepthPlane({
  depth,
  children,
  className,
}: {
  depth: number;
  children: React.ReactNode;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { off, strength, small } = useLandingMotion();
  useEffect(() => {
    const node = root.current;
    const anchor = node?.parentElement;
    if (!depth || off || !anchor || !node) return;
    const scroller = verticalRoot(anchor);
    let unsubscribe: (() => void) | undefined;
    const observe = observeMotion(anchor, (visible) => {
      unsubscribe?.();
      unsubscribe = undefined;
      if (!visible) return;
      unsubscribe = observeScroll(anchor, scroller, () => {
        const { top, size, viewport, limit, position } = scrollGeometry(anchor, scroller);
        const range = scrollRange(top, size, viewport, limit);
        if (!range) return;
        const progress = Math.min(
          1,
          Math.max(0, (position - range.start) / (range.end - range.start)),
        );
        node.style.translate = `0 ${(progress * 2 - 1) * depth * strength * (small ? 0.6 : 1)}px`;
      });
    });
    return () => {
      observe();
      unsubscribe?.();
      node.style.removeProperty("translate");
    };
  }, [depth, off, strength, small]);
  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}
