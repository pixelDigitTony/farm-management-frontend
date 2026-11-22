type VisibilityCallback = (visible: boolean, index: number) => void;

// Viewport observation includes clipping by nested scroll containers and horizontal rails.
const callbacks = new Map<Element, Set<VisibilityCallback>>();
const occlusionCallbacks = new Map<HTMLElement, Set<(paused: boolean) => void>>();
let occlusionObserver: MutationObserver | undefined;
function updateOcclusion() {
  const dialogOpen = Boolean(document.querySelector('[data-lp-dialog-motion][data-state="open"]'));
  for (const [node, listeners] of occlusionCallbacks)
    for (const notify of listeners)
      notify(document.hidden || (dialogOpen && !node.closest('[role="dialog"]')));
}
export function observeOcclusion(node: HTMLElement, notify: (paused: boolean) => void) {
  if (!occlusionCallbacks.size) {
    occlusionObserver = new MutationObserver(updateOcclusion);
    occlusionObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    document.addEventListener("visibilitychange", updateOcclusion);
  }
  const listeners = occlusionCallbacks.get(node) ?? new Set();
  listeners.add(notify);
  occlusionCallbacks.set(node, listeners);
  updateOcclusion();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) occlusionCallbacks.delete(node);
    if (!occlusionCallbacks.size) {
      occlusionObserver?.disconnect();
      occlusionObserver = undefined;
      document.removeEventListener("visibilitychange", updateOcclusion);
    }
  };
}
let observer: IntersectionObserver | undefined;

export function observeMotion(element: HTMLElement, callback: VisibilityCallback) {
  if (typeof IntersectionObserver === "undefined") return () => {};
  observer ??= new IntersectionObserver(
    (entries) => {
      const groups = new Map<Element, number>();
      for (const entry of entries) {
        const visible =
          entry.isIntersecting &&
          entry.intersectionRect.width > 0 &&
          entry.intersectionRect.height > 0;
        const group = entry.target.closest("[data-block-id]") ?? entry.target.parentElement;
        const index = group ? (groups.get(group) ?? 0) : 0;
        if (visible && group) groups.set(group, index + 1);
        for (const notify of callbacks.get(entry.target) ?? []) notify(visible, index);
      }
    },
    { threshold: [0, 0.001] },
  );
  let listeners = callbacks.get(element);
  if (!listeners) {
    listeners = new Set();
    callbacks.set(element, listeners);
    observer.observe(element);
  }
  listeners.add(callback);
  if (listeners.size > 1) {
    observer.unobserve(element);
    observer.observe(element);
  }
  return () => {
    listeners.delete(callback);
    if (!listeners.size) {
      observer?.unobserve(element);
      callbacks.delete(element);
    }
    if (!callbacks.size) {
      observer?.disconnect();
      observer = undefined;
    }
  };
}

const scrollCallbacks = new Set<() => void>();
let pendingFrame = 0;
let resizeObserver: ResizeObserver | undefined;
const resizeTargets = new Map<Element, number>();

function scheduleScroll() {
  if (document.hidden || pendingFrame) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    for (const update of scrollCallbacks) update();
  });
}

export function observeScroll(anchor: HTMLElement, root: HTMLElement, update: () => void) {
  if (!scrollCallbacks.size) {
    window.addEventListener("scroll", scheduleScroll, { passive: true, capture: true });
    window.addEventListener("resize", scheduleScroll);
    document.addEventListener("visibilitychange", scheduleScroll);
    if (typeof ResizeObserver !== "undefined") resizeObserver = new ResizeObserver(scheduleScroll);
  }
  scrollCallbacks.add(update);
  const targets = new Set([anchor, root, document.body]);
  for (const element of targets) {
    const count = resizeTargets.get(element) ?? 0;
    if (!count) resizeObserver?.observe(element);
    resizeTargets.set(element, count + 1);
  }
  update();
  return () => {
    scrollCallbacks.delete(update);
    for (const element of targets) {
      const count = resizeTargets.get(element) ?? 0;
      if (count > 1) resizeTargets.set(element, count - 1);
      else {
        resizeObserver?.unobserve(element);
        resizeTargets.delete(element);
      }
    }
    if (scrollCallbacks.size) return;
    window.removeEventListener("scroll", scheduleScroll, true);
    window.removeEventListener("resize", scheduleScroll);
    document.removeEventListener("visibilitychange", scheduleScroll);
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
  };
}

export function verticalRoot(element: HTMLElement) {
  let parent = element.parentElement;
  while (parent && parent !== document.body) {
    if (
      parent.scrollHeight > parent.clientHeight + 1 &&
      /^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)
    )
      return parent;
    parent = parent.parentElement;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

export function scrollGeometry(anchor: HTMLElement, root: HTMLElement) {
  const viewport = root === document.scrollingElement;
  const bounds = anchor.getBoundingClientRect();
  const origin = viewport ? 0 : root.getBoundingClientRect().top + root.clientTop;
  const height = root.clientHeight;
  return {
    top: bounds.top - origin + root.scrollTop,
    size: bounds.height,
    viewport: height,
    limit: Math.max(0, root.scrollHeight - height),
    position: root.scrollTop,
  };
}
