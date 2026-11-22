import { useCallback, useLayoutEffect, useRef } from "react";
import { useLandingMotion } from "./LandingMotion";
import { observeOcclusion, observeScroll, scrollGeometry, verticalRoot } from "./motion-runtime";

const duration = 1600;
const ease = "cubic-bezier(.42,0,.48,1)";
const sectionSelector = "[data-lp-motion-section]";
const settled = "translateX(0px)";
const departed = "translateX(105%)";

export function useBoutiqueRacks(ref: React.RefObject<HTMLElement | null>, layoutKey: string) {
  const { off, replay } = useLandingMotion();
  const replace = useRef<((commit?: () => void) => void) | undefined>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: A new row set or preview replay replaces the scroll and animation tracks.
  useLayoutEffect(() => {
    const container = ref.current;
    const rows = container?.querySelector<HTMLElement>(".lp-category-cabinets");
    if (!container || !rows || off || typeof Element.prototype.animate !== "function") return;
    const catalog = container;
    const list = rows;

    const racks = [...list.querySelectorAll<HTMLElement>(".lp-garment-cart")];
    const root = verticalRoot(catalog);
    const section = catalog.closest<HTMLElement>(sectionSelector);
    const fullPageSection = section && section !== root && root.contains(section) ? section : null;
    const header = catalog.closest(".lp-storefront")?.querySelector<HTMLElement>(".lp-header");
    const tracks = new Map<HTMLElement, Animation[]>();
    let occluded = false;
    let phase: "shopping" | "departing" | "after" | "filtering" = "shopping";
    let filterGeneration = 0;
    let applyFilter: (() => void) | undefined;
    let scrollFrame = 0;
    let quiet = 0;
    let pendingSettle: (() => void) | undefined;
    let touched = false;
    let intent = 0;
    let lastPosition = root.scrollTop;
    let entryUsed = false;
    let exitUsed = false;

    const within = (value: number, limit: number) => Math.max(0, Math.min(value, limit));
    const clearAlignment = () => {
      window.clearTimeout(quiet);
      pendingSettle = undefined;
      cancelAnimationFrame(scrollFrame);
      scrollFrame = 0;
    };

    function viewport() {
      const origin =
        root === document.scrollingElement ? 0 : root.getBoundingClientRect().top + root.clientTop;
      const inset =
        header && /^(sticky|fixed)$/.test(getComputedStyle(header).position)
          ? Math.max(0, header.getBoundingClientRect().bottom - origin)
          : 0;
      return { origin, inset, height: Math.max(1, root.clientHeight - inset) };
    }

    function positionFor(anchor: HTMLElement, view: ReturnType<typeof viewport>, height?: number) {
      const geometry = scrollGeometry(anchor, root);
      return within(
        geometry.top - view.inset - Math.max(0, view.height - (height ?? geometry.size)) / 2,
        geometry.limit,
      );
    }

    function align(target: number) {
      const start = root.scrollTop;
      const time = performance.now();
      function tick(now: number) {
        const p = Math.min((now - time) / 400, 1);
        root.scrollTo({ top: start + (target - start) * p * p * (3 - 2 * p), behavior: "instant" });
        scrollFrame = p < 1 ? requestAnimationFrame(tick) : 0;
      }
      scrollFrame = requestAnimationFrame(tick);
    }

    function stopRoll(cart: HTMLElement) {
      for (const track of tracks.get(cart) ?? []) track.cancel();
      tracks.delete(cart);
    }

    function park(cart: HTMLElement) {
      stopRoll(cart);
      delete cart.dataset.roll;
    }

    function roll(cart: HTMLElement, out: boolean, index = 0) {
      const from = getComputedStyle(cart).transform;
      const x = from === "none" ? 0 : new DOMMatrixReadOnly(from).m41;
      const distance = (out ? cart.offsetWidth * 1.05 : 0) - x;
      const tickets = [...cart.querySelectorAll<HTMLElement>(".lp-garment-ticket")];
      const aperture = out
        ? []
        : tickets.map((node) => ({ node, clipPath: getComputedStyle(node).clipPath }));
      stopRoll(cart);
      if (out) cart.dataset.roll = "departed";
      else delete cart.dataset.roll;
      const timing = {
        duration,
        delay: Math.min(index * 120, 360),
        fill: "backwards" as const,
        easing: ease,
      };
      const motion = cart.animate(
        [{ transform: from }, { transform: out ? departed : settled }],
        timing,
      );
      const wheels = [...cart.querySelectorAll<HTMLElement>(".lp-garment-caster i")].map((wheel) =>
        wheel.animate(
          [{ rotate: "0rad" }, { rotate: `${distance / Math.max(1, wheel.offsetWidth / 2)}rad` }],
          timing,
        ),
      );
      const reveals = aperture.map(({ node, clipPath }) =>
        node.animate([{ clipPath }, { clipPath: "inset(0 0% 0 0)" }], timing),
      );
      const group = [motion, ...wheels, ...reveals];
      tracks.set(cart, group);
      return motion.finished.then(
        () => {
          if (tracks.get(cart) === group) tracks.delete(cart);
          return true;
        },
        () => false,
      );
    }

    function inFrame(cart: HTMLElement, view: ReturnType<typeof viewport>) {
      const { top, bottom, height } = cart.getBoundingClientRect();
      return (
        Math.min(bottom, view.origin + view.inset + view.height) -
          Math.max(top, view.origin + view.inset) >=
        Math.min(height, view.height) * 0.12
      );
    }

    function successor() {
      let next = fullPageSection?.nextElementSibling;
      while (next) {
        if (next instanceof HTMLElement && next.matches(sectionSelector) && next.offsetHeight > 0)
          return next;
        next = next.nextElementSibling;
      }
      return undefined;
    }

    function finishScroll(view: ReturnType<typeof viewport>, dock: number, tail: number) {
      if (!intent || touched || occluded || phase !== "shopping") return;
      pendingSettle = undefined;
      intent = 0;
      const y = root.scrollTop;
      if (!entryUsed && y >= dock - view.height * 0.3 && y <= dock + view.height * 0.1) {
        entryUsed = true;
        align(dock);
      } else if (!exitUsed && y >= tail + view.height * 0.1 && y < tail + view.height * 0.55) {
        exitUsed = true;
        phase = "departing";
        const destination = successor();
        const leaving = racks.filter(
          (cart) => cart.dataset.roll !== "waiting" && inFrame(cart, view),
        );
        void Promise.all(leaving.map((cart, index) => roll(cart, true, index))).then((finished) => {
          if (phase !== "departing" || !finished.every(Boolean)) return;
          phase = "after";
          if (
            !occluded &&
            leaving.length &&
            destination?.isConnected &&
            destination.offsetHeight > 0
          ) {
            align(positionFor(destination, viewport()));
          }
        });
      }
    }

    function update() {
      if (occluded || phase === "filtering") return;
      const view = viewport();
      const y = root.scrollTop;
      const previous = lastPosition;
      lastPosition = y;
      if (phase === "after" && y < previous && !scrollFrame) {
        phase = "shopping";
        racks.forEach(park);
      }
      if (phase === "shopping") {
        let index = 0;
        for (const cart of racks) {
          if (cart.dataset.roll !== "waiting") continue;
          if (inFrame(cart, view)) void roll(cart, false, index++);
          else if (cart.getBoundingClientRect().bottom < view.origin + view.inset) park(cart);
        }
      }
      if (
        performance.now() > intent ||
        scrollFrame ||
        y === previous ||
        !fullPageSection ||
        !racks.length
      )
        return;
      const firstRow = list.firstElementChild?.getBoundingClientRect();
      if (!firstRow) return;
      const catalogHeight = catalog.getBoundingClientRect().height;
      const dock = positionFor(
        catalog,
        view,
        catalogHeight <= view.height
          ? catalogHeight
          : firstRow.bottom - catalog.getBoundingClientRect().top,
      );
      const tail = scrollGeometry(list, root).top + list.offsetHeight - view.inset - view.height;
      if (y < dock - view.height * 0.42) {
        entryUsed = exitUsed = false;
      }
      if (y < previous || phase !== "shopping") return;
      if (y > dock + view.height * 0.1) entryUsed = true;
      if (y >= tail + view.height * 0.55) exitUsed = true;
      window.clearTimeout(quiet);
      pendingSettle = () => finishScroll(view, dock, tail);
      if (!touched) quiet = window.setTimeout(pendingSettle, 120);
    }

    function interrupt() {
      clearAlignment();
      intent = 0;
      if (phase === "departing") {
        phase = "shopping";
        racks.forEach(park);
      }
    }

    function input(event: Event) {
      const target = event.target;
      if (root !== document.scrollingElement && target instanceof Node && !root.contains(target))
        return;
      if (event instanceof WheelEvent && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      if (
        event instanceof KeyboardEvent &&
        (!["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key) ||
          (target instanceof Element &&
            target.closest("button,input,select,textarea,[contenteditable]")))
      )
        return;
      interrupt();
      if (phase !== "filtering") intent = performance.now() + 1000;
    }

    function touchStart(event: TouchEvent) {
      touched = true;
      input(event);
    }

    function touchEnd() {
      touched = false;
      if (pendingSettle) quiet = window.setTimeout(pendingSettle, 120);
    }

    function focus(event: FocusEvent) {
      interrupt();
      if (!(event.target instanceof Element)) return;
      const cart = event.target
        .closest(".lp-cabinet")
        ?.querySelector<HTMLElement>(".lp-garment-cart");
      if (cart && racks.includes(cart) && phase !== "filtering") park(cart);
    }

    for (const cart of racks) cart.dataset.roll = "waiting";
    const stopScroll = observeScroll(catalog, root, update);
    const stopOcclusion = observeOcclusion(catalog, (hidden) => {
      occluded = hidden;
      if (hidden) interrupt();
      else update();
    });

    const scrollTarget = root === document.scrollingElement ? window : root;
    scrollTarget.addEventListener("wheel", input, { passive: true });
    scrollTarget.addEventListener("keydown", input);
    scrollTarget.addEventListener("touchstart", touchStart as EventListener, { passive: true });
    scrollTarget.addEventListener("touchend", touchEnd, { passive: true });
    scrollTarget.addEventListener("touchcancel", touchEnd, { passive: true });
    scrollTarget.addEventListener("pointerdown", interrupt, { passive: true });
    scrollTarget.addEventListener("focusin", focus as EventListener);

    replace.current = (commit) => {
      applyFilter = commit;
      if (phase === "filtering" && commit) return;
      if (!commit) {
        if (phase !== "filtering") return;
        ++filterGeneration;
        phase = "shopping";
        list.inert = false;
        racks.filter((cart) => cart.dataset.roll === "departed").forEach(park);
        return;
      }
      const generation = ++filterGeneration;
      interrupt();
      phase = "filtering";
      list.inert = true;
      const view = viewport();
      const outgoing = racks.filter(
        (cart) => cart.dataset.roll !== "waiting" && inFrame(cart, view),
      );
      if (!outgoing.length || occluded) {
        commit();
        return;
      }
      void Promise.all(outgoing.map((cart, index) => roll(cart, true, index))).then(() => {
        if (generation === filterGeneration) applyFilter?.();
      });
    };

    return () => {
      ++filterGeneration;
      replace.current = undefined;
      phase = "after";
      clearAlignment();
      stopScroll();
      stopOcclusion();
      list.inert = false;
      racks.forEach(park);
      scrollTarget.removeEventListener("wheel", input);
      scrollTarget.removeEventListener("keydown", input);
      scrollTarget.removeEventListener("touchstart", touchStart as EventListener);
      scrollTarget.removeEventListener("touchend", touchEnd);
      scrollTarget.removeEventListener("touchcancel", touchEnd);
      scrollTarget.removeEventListener("pointerdown", interrupt);
      scrollTarget.removeEventListener("focusin", focus as EventListener);
    };
  }, [ref, layoutKey, off, replay]);

  return useCallback((commit?: () => void) => {
    if (replace.current) replace.current(commit);
    else commit?.();
  }, []);
}
