import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { CatalogDiscountPrice } from "@/components/CatalogDiscountPrice";
import { LandingDialogContent } from "@/components/landing-page/motion/LandingDialogContent";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { effectivePrice } from "@/lib/catalog-discounts";
import { landingThemeStyle, STOREFRONT_PORTAL_CLASS } from "@/lib/landing-page/theme";
import { formatPeso } from "@/lib/utils";
import type {
  FarmProductCrop,
  FarmVessel,
  LandingCatalogItem,
  LandingPageComponent,
  LandingPageTheme,
  TemplateId,
} from "@/types/landing-page";
import { useLandingMotion } from "../motion/LandingMotion";
import { useFarmEntrance } from "../motion/useFarmEntrance";
import { FarmProductFrame } from "./FarmProductFrame";
import { FarmRotisserie } from "./FarmRotisserie";
import {
  FARM_SEARCH_EVENT,
  farmCategoryAnchorId,
  farmCategoryGroupKey,
  farmDirectoryAnchorId,
  farmKitchenAnchorId,
  farmOrderAnchorId,
  kitchenTarget,
  resolveDepartmentVessel,
} from "./farm-market-frames";

const SLIDE_DURATION_MS = 2000;

type TextStyles = {
  heading?: CSSProperties;
  body?: CSSProperties;
  label?: CSSProperties;
};

type DynamicCategoryGroup = {
  groupKey: string;
  rawCategoryId: string;
  label: string;
  anchorId: string;
  vessel: FarmVessel;
  featuredKey?: string;
  items: LandingCatalogItem[];
};

function mod(index: number, length: number) {
  return ((index % length) + length) % length;
}

function getItemPricing(item: LandingCatalogItem, now: number) {
  const purchasable = item.variants.filter((variant) => variant.isAvailable);
  const available = item.isAvailable && (!item.variants.length || purchasable.length > 0);
  const lowest = [...purchasable].sort(
    (a, b) => effectivePrice(a, now, item.discount) - effectivePrice(b, now, item.discount),
  )[0];
  const pricing = lowest ? { ...lowest, discount: item.discount } : item;
  const price = effectivePrice(pricing, now);
  return { available, lowest, pricing, price };
}

export function FarmSunMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 66 54" aria-hidden="true">
      <g
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeWidth="2.6"
      >
        <path d="M4 29Q22 23 52 45 M4 34Q20 30 44 49 M9 40Q21 39 34 51 M16 46L23 50 M31 33Q48 23 62 29 M38 36Q51 30 61 34 M45 40Q54 36 58 39" />
        <path d="M32 4v6M20 6l2.5 5.5M10 13l5 4M5 22l6 1M44 6l-2.5 5.5M54 13l-5 4M60 22l-6 1" />
      </g>
      <path d="M17 24a15.5 15.5 0 0 1 31 0q-9 1-17 5-6-3-14-5" fill="#d14422" />
    </svg>
  );
}

function ArrowIcon({ direction = "right" }: { direction?: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      {direction === "left" ? (
        <path d="M21 12H4m7-7-7 7 7 7" />
      ) : (
        <path d="M3 12h17m-7-7 7 7-7 7" />
      )}
    </svg>
  );
}

// Leave a vacant column between successive pairs so each product appears only
// once at rest. Interpolate the gap too, keeping Next and Previous directional.
function slotOffset(slot: number, position: number, count: number) {
  if (count !== 2) return slot - position;
  const left = Math.floor(position);
  const column = (index: number) => index + Math.floor(index / 2);
  const gap = column(left + 1) - column(left);
  return column(slot) - column(left) - gap * (position - left);
}

function computeSlotStyles(
  offset: number,
  vessel: FarmVessel,
  moving: boolean,
): Record<string, string> {
  const d = Math.min(1, Math.abs(offset));
  const styles: Record<string, string> = {
    "--farm-x": offset.toFixed(4),
    "--farm-size": (1 - 0.145 * d).toFixed(4),
    "--farm-linen": Math.max(0, 1 - d).toFixed(4),
    "--farm-weight": (1 - 0.09 * d).toFixed(4),
    "--farm-compare": Math.max(0, 1 - Math.abs(Math.abs(offset) - 1) * 1.45).toFixed(4),
    zIndex: String(10 - Math.min(6, Math.round(Math.abs(offset)))),
  };
  if (vessel === "CHAFING_DISH") {
    styles["--farm-shine"] = Math.max(-1, Math.min(1, offset)).toFixed(4);
    styles["--farm-glint"] = moving ? Math.max(0, 1 - d * 0.9).toFixed(4) : "0";
  }
  return styles;
}

function FarmCounterRow({
  group,
  selectedKey,
  onSelectKey,
  directoryId,
  showDirectory,
  kitchenId,
  crops,
  now,
  showPurchaseAction,
  showQuickView,
  showShopNow,
  addLabel,
  cartPending,
  onAdd,
  onOpenDetail,
  textStyles,
}: {
  group: DynamicCategoryGroup;
  selectedKey: string;
  onSelectKey: (productKey: string) => void;
  directoryId: string;
  showDirectory: boolean;
  kitchenId?: string;
  crops?: FarmProductCrop[];
  now: number;
  showPurchaseAction: boolean;
  showQuickView: boolean;
  showShopNow: boolean;
  addLabel: string;
  cartPending?: boolean;
  onAdd: (item: LandingCatalogItem, element: HTMLElement, shopNow?: boolean) => void;
  onOpenDetail: (item: LandingCatalogItem, element: HTMLElement, shopNow?: boolean) => void;
  textStyles: TextStyles;
}) {
  const { off } = useLandingMotion();
  const titleId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLFieldSetElement>(null);
  const slotRefs = useRef(new Map<number, HTMLButtonElement>());
  const pointerRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const suppressClickRef = useRef(false);

  const items = group.items;
  const count = items.length;
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.key === selectedKey),
  );
  const activeItem = items[activeIndex] ?? items[0];

  const [centerSlot, setCenterSlot] = useState(activeIndex);
  const [movingPair, setMovingPair] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const posRef = useRef(activeIndex);
  const targetSlotRef = useRef(activeIndex);
  const animRef = useRef<{
    frame: number;
    start: number;
    from: number;
    to: number;
  } | null>(null);

  useFarmEntrance(sectionRef, railRef);

  const paintSlots = useCallback(
    (position: number, moving: boolean) => {
      for (const [slotIndex, node] of slotRefs.current.entries()) {
        const offset = slotOffset(slotIndex, position, count);
        const css = computeSlotStyles(offset, group.vessel, moving);
        for (const [prop, val] of Object.entries(css)) {
          if (prop.startsWith("--")) node.style.setProperty(prop, val);
          else node.style.zIndex = val;
        }
      }
    },
    [count, group.vessel],
  );

  const stopAnimation = useCallback(() => {
    if (animRef.current?.frame) cancelAnimationFrame(animRef.current.frame);
    animRef.current = null;
  }, []);

  const announceSelection = useCallback(
    (item: LandingCatalogItem, idx: number) => {
      const { available, price } = getItemPricing(item, now);
      const priceLabel = available ? formatPeso(price) : "Currently unavailable";
      setAnnouncement(
        `${group.label}: ${item.name}, ${item.description ? `${item.description}, ` : ""}${priceLabel}, item ${idx + 1} of ${items.length}`,
      );
    },
    [group.label, items.length, now],
  );

  const turnToSlot = useCallback(
    (nextSlot: number, notify = true) => {
      if (count <= 1) return;
      const nextIndex = mod(nextSlot, count);
      const nextItem = items[nextIndex];
      if (!nextItem) return;

      targetSlotRef.current = nextSlot;
      if (notify) {
        onSelectKey(nextItem.key);
        announceSelection(nextItem, nextIndex);
      }

      if (off) {
        setMovingPair(false);
        stopAnimation();
        posRef.current = nextSlot;
        setCenterSlot(nextSlot);
        paintSlots(nextSlot, false);
        return;
      }

      const startFrom = posRef.current;
      if (Math.abs(nextSlot - startFrom) < 0.0001) {
        setMovingPair(false);
        stopAnimation();
        posRef.current = nextSlot;
        setCenterSlot(nextSlot);
        paintSlots(nextSlot, false);
        return;
      }

      stopAnimation();
      setMovingPair(count === 2);
      const start = performance.now();
      const tick = (timestamp: number) => {
        const t = Math.max(0, Math.min(1, (timestamp - start) / SLIDE_DURATION_MS));
        const eased = 1 - (1 - t) ** 3;
        const pos = startFrom + (nextSlot - startFrom) * eased;
        posRef.current = pos;
        const rounded = Math.round(pos);
        setCenterSlot((prev) => (prev === rounded ? prev : rounded));
        paintSlots(pos, t < 1);
        if (t < 1) {
          animRef.current = {
            frame: requestAnimationFrame(tick),
            start,
            from: startFrom,
            to: nextSlot,
          };
        } else {
          setMovingPair(false);
          animRef.current = null;
          posRef.current = nextSlot;
          setCenterSlot(nextSlot);
          paintSlots(nextSlot, false);
        }
      };
      animRef.current = {
        frame: requestAnimationFrame(tick),
        start,
        from: startFrom,
        to: nextSlot,
      };
    },
    [announceSelection, count, items, off, onSelectKey, paintSlots, stopAnimation],
  );

  const stepBy = useCallback(
    (delta: number) => {
      if (count <= 1) return;
      turnToSlot(targetSlotRef.current + delta);
    },
    [count, turnToSlot],
  );

  const jumpToIndex = useCallback(
    (targetIdx: number, notify = true) => {
      if (count <= 1) return;
      const currentMod = mod(targetSlotRef.current, count);
      let delta = targetIdx - currentMod;
      if (delta > count / 2) delta -= count;
      if (delta < -count / 2) delta += count;
      turnToSlot(targetSlotRef.current + delta, notify);
    },
    [count, turnToSlot],
  );

  // Sync external selection changes (e.g. search modal jump or highlightKey update)
  useEffect(() => {
    if (count <= 1) {
      stopAnimation();
      posRef.current = 0;
      targetSlotRef.current = 0;
      setCenterSlot(0);
      return;
    }
    const currentIndex = mod(targetSlotRef.current, count);
    if (currentIndex !== activeIndex) {
      jumpToIndex(activeIndex, false);
    }
  }, [activeIndex, count, jumpToIndex, stopAnimation]);

  // Snap to the intended item when reduced motion is enabled mid-slide.
  useEffect(() => {
    if (off && animRef.current) {
      setMovingPair(false);
      stopAnimation();
      posRef.current = targetSlotRef.current;
      setCenterSlot(targetSlotRef.current);
    }
    paintSlots(posRef.current, Boolean(animRef.current));
  }, [off, paintSlots, stopAnimation]);

  useEffect(() => () => stopAnimation(), [stopAnimation]);

  if (!activeItem) return null;

  const activePricing = getItemPricing(activeItem, now);
  const renderedSlots: number[] =
    count === 1
      ? [0]
      : count === 2 && !movingPair
        ? [centerSlot - mod(centerSlot, 2), centerSlot - mod(centerSlot, 2) + 1]
        : [-3, -2, -1, 0, 1, 2, 3].map((offset) => centerSlot + offset);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (count <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      stepBy(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      stepBy(1);
    } else if (event.key === "Home") {
      event.preventDefault();
      jumpToIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      jumpToIndex(count - 1);
    }
  };

  return (
    <section
      id={group.anchorId}
      ref={sectionRef}
      data-farm-owned={`counter:${group.groupKey}`}
      data-vessel={group.vessel}
      className="lp-farm-counter"
      aria-labelledby={titleId}
      tabIndex={-1}
      aria-roledescription="carousel"
    >
      {(showDirectory || kitchenId) && (
        <nav className="lp-farm-counter-nav" aria-label={`${group.label} shortcuts`}>
          {showDirectory && (
            <a href={`#${directoryId}`} style={textStyles.label}>
              ← All departments
            </a>
          )}
          {kitchenId && (
            <a href={`#${kitchenId}`} style={textStyles.label}>
              Lechon on the spit
            </a>
          )}
        </nav>
      )}

      <h2 id={titleId} style={textStyles.heading}>
        {group.label}
      </h2>

      <fieldset
        ref={railRef}
        className="lp-farm-rail"
        data-single={count === 1 ? "true" : undefined}
        aria-label={
          count > 1
            ? `${group.label} products. Use Left, Right, Home, or End keys to browse.`
            : `${group.label} product`
        }
        tabIndex={count > 1 ? 0 : undefined}
        onKeyDown={handleKeyDown}
        onPointerDown={(event) => {
          if (count <= 1 || !event.isPrimary || event.button !== 0) return;
          pointerRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
          suppressClickRef.current = false;
        }}
        onPointerUp={(event) => {
          const start = pointerRef.current;
          if (!start || start.id !== event.pointerId) return;
          pointerRef.current = null;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (Math.abs(dx) > 38 && Math.abs(dx) > 1.35 * Math.abs(dy)) {
            suppressClickRef.current = true;
            stepBy(dx < 0 ? 1 : -1);
          }
        }}
        onPointerCancel={(event) => {
          if (pointerRef.current?.id === event.pointerId) pointerRef.current = null;
        }}
      >
        {renderedSlots.map((slotIndex) => {
          const item = items[mod(slotIndex, count)];
          if (!item) return null;
          const isCenter = slotIndex === targetSlotRef.current;
          const offset = slotOffset(slotIndex, posRef.current, count);
          const slotCss = computeSlotStyles(offset, group.vessel, Boolean(animRef.current));
          const itemPrice = getItemPricing(item, now);
          const nearSlot = Math.abs(slotOffset(slotIndex, targetSlotRef.current, count)) <= 1;

          return (
            <button
              key={`slot-${slotIndex}`}
              ref={(node) => {
                if (node) slotRefs.current.set(slotIndex, node);
                else slotRefs.current.delete(slotIndex);
              }}
              type="button"
              className="lp-farm-vessel"
              aria-current={isCenter ? "true" : undefined}
              aria-hidden={!nearSlot || undefined}
              tabIndex={-1}
              aria-label={
                isCenter ? `${item.name}, selected` : `View ${item.name} in ${group.label}`
              }
              style={slotCss as CSSProperties}
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                if (!isCenter && count > 1) {
                  turnToSlot(slotIndex);
                }
              }}
            >
              <FarmProductFrame
                vessel={group.vessel}
                imageUrl={item.mediaUrls[0]}
                productName={item.name}
                productKey={item.key}
                crops={crops}
              />
              {count > 1 && (
                <span className="lp-farm-compare" aria-hidden="true">
                  {item.name}
                  <b>
                    {itemPrice.available
                      ? `${item.variants.length ? "From " : ""}${formatPeso(itemPrice.price)}`
                      : "Unavailable"}
                  </b>
                </span>
              )}
            </button>
          );
        })}
      </fieldset>

      <div className="lp-farm-purchase">
        {count > 1 && (
          <button
            type="button"
            className="lp-farm-round"
            aria-label={`Previous product in ${group.label}`}
            onClick={() => stepBy(-1)}
          >
            <ArrowIcon direction="left" />
          </button>
        )}

        <div className="lp-farm-details">
          <h3 className="lp-farm-product-name" style={textStyles.heading}>
            {activeItem.name}
          </h3>
          {activeItem.description && (
            <p className="lp-farm-product-note" style={textStyles.body}>
              {activeItem.description}
            </p>
          )}
          {(!showPurchaseAction || activeItem.discount || activeItem.variants.length > 0) && (
            <div className="lp-farm-product-price">
              {activePricing.available ? (
                <CatalogDiscountPrice
                  typography={textStyles}
                  now={now}
                  liveCountdown
                  from={activeItem.variants.length > 0}
                  pricing={activePricing.pricing}
                />
              ) : (
                <p className="lp-farm-product-note" style={textStyles.body}>
                  Currently unavailable
                </p>
              )}
            </div>
          )}

          {count > 1 &&
            (count <= 12 ? (
              <div className="lp-farm-dots" aria-hidden="true">
                {items.map((item, idx) => (
                  <i key={item.key} className={idx === activeIndex ? "is-here" : undefined} />
                ))}
              </div>
            ) : (
              <span className="lp-farm-dots-count" aria-hidden="true">
                {activeIndex + 1} / {count}
              </span>
            ))}
        </div>

        {count > 1 && (
          <button
            type="button"
            className="lp-farm-round"
            aria-label={`Next product in ${group.label}`}
            onClick={() => stepBy(1)}
          >
            <ArrowIcon direction="right" />
          </button>
        )}
      </div>
      {showPurchaseAction ? (
        <button
          type="button"
          className="lp-farm-primary lp-farm-add"
          style={textStyles.label}
          disabled={!activePricing.available || cartPending}
          onClick={(event) => onAdd(activeItem, event.currentTarget, showShopNow)}
        >
          <span className="lp-farm-add-meta">
            <span>
              {!activePricing.available
                ? "Currently unavailable"
                : activeItem.variants.length
                  ? "Choose options"
                  : addLabel === "Add"
                    ? `Add ${activeItem.name}`
                    : addLabel}
            </span>
          </span>
          {activePricing.available && (
            <span className="lp-farm-add-meta">
              <span>
                {activeItem.variants.length ? "From " : ""}
                {formatPeso(activePricing.price)}
              </span>
              <span className="lp-farm-add-plus" aria-hidden="true">
                +
              </span>
            </span>
          )}
        </button>
      ) : showQuickView ? (
        <button
          type="button"
          className="lp-farm-primary"
          style={textStyles.label}
          onClick={(event) => onOpenDetail(activeItem, event.currentTarget)}
        >
          View details
        </button>
      ) : null}

      <p className="lp-sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </section>
  );
}

function FarmDirectorySection({
  id,
  heading,
  body,
  groups,
  selectedKeys,
  rotisserieTargetGroupKey,
  kitchenId,
  crops,
  now,
  textStyles,
}: {
  id: string;
  heading: string;
  body?: string;
  groups: DynamicCategoryGroup[];
  selectedKeys: Record<string, string>;
  rotisserieTargetGroupKey?: string;
  kitchenId?: string;
  crops?: FarmProductCrop[];
  now: number;
  textStyles: TextStyles;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const stallsRef = useRef<HTMLDivElement>(null);
  useFarmEntrance(sectionRef, stallsRef);

  const headingLines =
    heading === "Featured products"
      ? ["Featured", "products"]
      : heading.split("\n").filter(Boolean);

  return (
    <section
      id={id}
      ref={sectionRef}
      data-farm-owned="featured"
      className="lp-farm-featured"
      aria-label={heading}
    >
      <div className="lp-farm-awning" aria-hidden="true" />
      <h2 style={textStyles.heading}>
        {headingLines.length > 1 ? (
          <>
            {headingLines[0]} <em>{headingLines.slice(1).join(" ")}</em>
          </>
        ) : (
          heading
        )}
      </h2>
      {body && (
        <p className="lp-farm-featured-sub" style={textStyles.body}>
          {body}
        </p>
      )}
      <div ref={stallsRef} className="lp-farm-stalls" data-count={String(groups.length)}>
        {groups.map((group) => {
          const chosenKey = selectedKeys[group.groupKey] ?? group.featuredKey;
          const activeItem =
            group.items.find((item) => item.key === chosenKey) ??
            group.items.find((item) => item.key === group.featuredKey) ??
            group.items[0];
          const availablePrices = group.items
            .map((item) => getItemPricing(item, now))
            .filter((entry) => entry.available)
            .map((entry) => entry.price);
          const minPrice = availablePrices.length ? Math.min(...availablePrices) : undefined;
          const href =
            kitchenId && group.groupKey === rotisserieTargetGroupKey
              ? `#${kitchenId}`
              : `#${group.anchorId}`;

          return (
            <a key={group.groupKey} className="lp-farm-stall" href={href}>
              {activeItem && (
                <FarmProductFrame
                  vessel={group.vessel}
                  imageUrl={activeItem.mediaUrls[0]}
                  productName={activeItem.name}
                  productKey={activeItem.key}
                  crops={crops}
                />
              )}
              <div>
                <h3 style={textStyles.heading}>{group.label}</h3>
                <span className="lp-farm-stall-price" style={textStyles.body}>
                  {minPrice !== undefined
                    ? `From ${formatPeso(minPrice)}`
                    : "Currently unavailable"}
                </span>
              </div>
              <span className="lp-farm-round" aria-hidden="true">
                <ArrowIcon direction="right" />
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}

function FarmInlineOrderSection({
  id,
  keepShoppingHref,
  inlineOrder,
  textStyles,
}: {
  id: string;
  keepShoppingHref: string;
  inlineOrder: ReactNode;
  textStyles: TextStyles;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  useFarmEntrance(sectionRef, receiptRef);

  return (
    <section
      id={id}
      ref={sectionRef}
      data-farm-owned="order"
      className="lp-farm-order"
      aria-label="Your basket"
    >
      <div className="lp-farm-checkout-grid">
        <div className="lp-farm-thanks">
          <FarmSunMark />
          <h2 style={textStyles.heading}>
            Your <em>basket.</em>
          </h2>
          <a href={keepShoppingHref} style={textStyles.label}>
            ← Keep shopping
          </a>
        </div>
        <div ref={receiptRef} className="lp-farm-receipt">
          {inlineOrder}
        </div>
      </div>
    </section>
  );
}

export function FarmMarketCatalog({
  block,
  bound,
  now,
  enabled,
  showPurchaseAction,
  cartPending,
  theme,
  templateId,
  inlineOrder,
  highlightKey,
  notice,
  textStyles,
  isPrimaryMarket,
  registerDialog,
  onAdd,
  onOpenDetail,
}: {
  block: Extract<LandingPageComponent, { type: "CATALOG" | "MENU" }>;
  bound: LandingCatalogItem[];
  now: number;
  enabled: boolean;
  showPurchaseAction: boolean;
  cartPending?: boolean;
  theme: LandingPageTheme;
  templateId?: TemplateId;
  inlineOrder?: ReactNode;
  highlightKey?: string;
  notice: string;
  textStyles: TextStyles;
  isPrimaryMarket: boolean;
  registerDialog?: (id: string, open: boolean) => void;
  onAdd: (item: LandingCatalogItem, element: HTMLElement, shopNow?: boolean) => void;
  onOpenDetail: (item: LandingCatalogItem, element: HTMLElement, shopNow?: boolean) => void;
}) {
  const appearance = block.appearance;
  const [selectedKeys, setSelectedKeys] = useState<Record<string, string>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [resultLimit, setResultLimit] = useState(24);
  const [searchAdded, setSearchAdded] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Build dynamic category groups (supports 1 to 200+ categories; empty categories omitted)
  const groups = useMemo<DynamicCategoryGroup[]>(() => {
    const grouped = new Map<
      string,
      { rawCategoryId: string; label: string; items: LandingCatalogItem[] }
    >();
    for (const item of bound) {
      const key = farmCategoryGroupKey(item);
      const existing = grouped.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        grouped.set(key, {
          rawCategoryId: item.categoryId ?? "",
          label: item.category || "Collection",
          items: [item],
        });
      }
    }
    return [...grouped.entries()].map(([groupKey, entry], index) => {
      const binding = entry.rawCategoryId
        ? appearance?.farmDepartments?.find((dept) => dept.categoryId === entry.rawCategoryId)
        : undefined;
      const explicitFeatured = binding?.featuredKey
        ? entry.items.find((item) => item.key === binding.featuredKey)?.key
        : undefined;
      const defaultFeatured =
        explicitFeatured ??
        entry.items.find((item) => getItemPricing(item, now).available)?.key ??
        entry.items[0]?.key;
      return {
        groupKey,
        rawCategoryId: entry.rawCategoryId,
        label: entry.label,
        anchorId: farmCategoryAnchorId(block.id, groupKey),
        vessel: resolveDepartmentVessel(entry.rawCategoryId, index, appearance?.farmDepartments),
        featuredKey: defaultFeatured,
        items: entry.items,
      };
    });
  }, [appearance?.farmDepartments, block.id, bound, now]);

  // When inventory changes keep the selected item's nearest surviving neighbor.
  const priorGroups = useRef(groups);
  useEffect(() => {
    const previous = priorGroups.current;
    priorGroups.current = groups;
    if (previous === groups) return;
    const changes: Record<string, string> = {};
    for (const group of groups) {
      const key = selectedKeys[group.groupKey];
      if (!key || group.items.some((item) => item.key === key)) continue;
      const prior = previous.find((entry) => entry.groupKey === group.groupKey)?.items;
      const index = prior?.findIndex((item) => item.key === key) ?? -1;
      if (!prior || index < 0) continue;
      const remaining = new Set(group.items.map((item) => item.key));
      for (let distance = 1; distance < prior.length; distance++) {
        const neighbor = [prior[index + distance], prior[index - distance]].find(
          (item) => item && remaining.has(item.key),
        );
        if (neighbor) {
          changes[group.groupKey] = neighbor.key;
          break;
        }
      }
    }
    if (Object.keys(changes).length) setSelectedKeys((keys) => ({ ...keys, ...changes }));
  }, [groups, selectedKeys]);

  // Sync external highlight jumps into the corresponding dynamic category
  useEffect(() => {
    if (!highlightKey) return;
    const match = bound.find((item) => item.key === highlightKey);
    if (!match) return;
    const key = farmCategoryGroupKey(match);
    setSelectedKeys((previous) =>
      previous[key] === match.key ? previous : { ...previous, [key]: match.key },
    );
  }, [bound, highlightKey]);

  const setDialogState = useCallback(
    (open: boolean) => {
      registerDialog?.(`farm-search:${block.id}`, open);
      setSearchOpen(open);
      if (open) {
        returnFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setSearchQuery("");
        setSearchAdded(false);
        setResultLimit(24);
      }
    },
    [block.id, registerDialog],
  );

  useEffect(() => {
    return () => registerDialog?.(`farm-search:${block.id}`, false);
  }, [block.id, registerDialog]);

  // Listen for Header search trigger on the primary market block (or targeted by blockId)
  useEffect(() => {
    const onOpenSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ blockId?: string }>).detail;
      if (detail?.blockId ? detail.blockId === block.id : isPrimaryMarket) {
        setDialogState(true);
      }
    };
    window.addEventListener(FARM_SEARCH_EVENT, onOpenSearch);
    return () => window.removeEventListener(FARM_SEARCH_EVENT, onOpenSearch);
  }, [block.id, isPrimaryMarket, setDialogState]);

  const directoryId = farmDirectoryAnchorId(block.id);
  const kitchenId = farmKitchenAnchorId(block.id);
  const orderId = farmOrderAnchorId(block.id);
  const showDirectory = appearance?.showDirectory !== false;
  const targetKey = kitchenTarget(block, bound);
  const rotisserieTargetGroup = groups.find((group) => group.groupKey === targetKey);

  const searchMatches = useMemo(() => {
    if (!searchOpen) return [];
    const term = searchQuery.trim().toLocaleLowerCase();
    const entries = groups.flatMap((group) => group.items.map((item) => ({ item, group })));
    if (!term) return entries;
    return entries.filter(({ item, group }) =>
      `${item.name} ${item.description} ${group.label} ${item.variants
        .map(
          (variant) =>
            `${variant.name} ${variant.attributes.map((a) => `${a.name} ${a.value}`).join(" ")}`,
        )
        .join(" ")}`
        .toLocaleLowerCase()
        .includes(term),
    );
  }, [groups, searchQuery, searchOpen]);

  const heading =
    block.content.heading || (block.type === "MENU" ? "Featured menu" : "Featured products");
  const addLabel = appearance?.addLabel || "Add to basket";
  const showQuickView = appearance?.showQuickView !== false;
  const showShopNow = appearance?.showShopNow === true;

  if (!groups.length) {
    return (
      <>
        <div className="lp-farm-empty" role="status">
          <p style={textStyles.body}>
            {block.type === "MENU"
              ? "No menu items available right now."
              : "No products available right now."}
          </p>
        </div>
        {appearance?.orderPresentation === "INLINE_SUMMARY" && enabled && inlineOrder && (
          <FarmInlineOrderSection
            id={orderId}
            keepShoppingHref="#welcome"
            inlineOrder={inlineOrder}
            textStyles={textStyles}
          />
        )}
      </>
    );
  }

  return (
    <div className="lp-farm-market-flow">
      {showDirectory && (
        <FarmDirectorySection
          id={directoryId}
          heading={heading}
          body={block.content.body}
          groups={groups}
          selectedKeys={selectedKeys}
          rotisserieTargetGroupKey={rotisserieTargetGroup?.groupKey}
          kitchenId={rotisserieTargetGroup ? kitchenId : undefined}
          crops={appearance?.farmProductCrops}
          now={now}
          textStyles={textStyles}
        />
      )}

      {groups.map((group) => {
        const isRotisserieTarget = rotisserieTargetGroup?.groupKey === group.groupKey;
        const selectedKey =
          selectedKeys[group.groupKey] &&
          group.items.some((item) => item.key === selectedKeys[group.groupKey])
            ? (selectedKeys[group.groupKey] as string)
            : (group.featuredKey ?? group.items[0]?.key ?? "");

        return (
          <Fragment key={group.groupKey}>
            {isRotisserieTarget && (
              <FarmRotisserie
                id={kitchenId}
                config={appearance?.farmRotisserie}
                targetHref={`#${group.anchorId}`}
                targetLabel={`Shop ${group.label.toLowerCase()}`}
                headingStyle={textStyles.heading}
                bodyStyle={textStyles.body}
                labelStyle={textStyles.label}
              />
            )}
            <FarmCounterRow
              group={group}
              selectedKey={selectedKey}
              onSelectKey={(productKey) =>
                setSelectedKeys((previous) => ({ ...previous, [group.groupKey]: productKey }))
              }
              directoryId={directoryId}
              showDirectory={showDirectory}
              kitchenId={isRotisserieTarget ? kitchenId : undefined}
              crops={appearance?.farmProductCrops}
              now={now}
              showPurchaseAction={showPurchaseAction}
              showQuickView={showQuickView}
              showShopNow={showShopNow}
              addLabel={addLabel}
              cartPending={cartPending}
              onAdd={onAdd}
              onOpenDetail={onOpenDetail}
              textStyles={textStyles}
            />
          </Fragment>
        );
      })}

      {appearance?.orderPresentation === "INLINE_SUMMARY" && enabled && inlineOrder && (
        <FarmInlineOrderSection
          id={orderId}
          keepShoppingHref={`#${showDirectory ? directoryId : (groups[0]?.anchorId ?? block.id)}`}
          inlineOrder={inlineOrder}
          textStyles={textStyles}
        />
      )}

      <p className="lp-sr-only" role="status">
        {!searchOpen && notice}
      </p>

      <Dialog open={searchOpen} onOpenChange={setDialogState}>
        <LandingDialogContent
          className={`max-w-xl ${STOREFRONT_PORTAL_CLASS} lp-template-${templateId ?? "custom"}`}
          style={landingThemeStyle(theme)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus({ preventScroll: true });
            returnFocus.current = null;
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchInputRef.current?.focus();
          }}
        >
          <DialogTitle style={textStyles.heading}>
            {block.type === "MENU" ? "Search the menu" : "Search the market"}
          </DialogTitle>
          <DialogDescription style={textStyles.body}>
            Find items by name, category, or option.
          </DialogDescription>
          <input
            ref={searchInputRef}
            data-lp-search
            type="search"
            className="lp-farm-search-input"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setResultLimit(24);
              setSearchAdded(false);
            }}
            placeholder="Search products, cuts, or dishes..."
            aria-label="Search market items"
          />
          {searchAdded && notice && <p role="status">{notice}</p>}
          <div className="lp-farm-search-results">
            {searchMatches.length ? (
              searchMatches.slice(0, resultLimit).map(({ item, group }) => {
                const pricing = getItemPricing(item, now);
                return (
                  <div key={item.key} className="lp-farm-search-row">
                    <button
                      type="button"
                      className="lp-farm-search-link"
                      onClick={() => {
                        setSelectedKeys((previous) => ({
                          ...previous,
                          [group.groupKey]: item.key,
                        }));
                        returnFocus.current = document.getElementById(group.anchorId);
                        setDialogState(false);
                        requestAnimationFrame(() => {
                          const behavior =
                            typeof window !== "undefined" &&
                            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
                              ? "instant"
                              : "smooth";
                          document
                            .getElementById(group.anchorId)
                            ?.scrollIntoView?.({ behavior, block: "start" });
                        });
                      }}
                    >
                      <FarmProductFrame
                        vessel={group.vessel}
                        imageUrl={item.mediaUrls[0]}
                        productName={item.name}
                        productKey={item.key}
                        crops={appearance?.farmProductCrops}
                        className="lp-farm-search-thumb"
                      />
                      <span>
                        <span style={{ display: "block" }}>{item.name}</span>
                        <small style={{ color: "var(--farm-muted, #445d50)", fontWeight: 600 }}>
                          {group.label} ·{" "}
                          {pricing.available
                            ? `${item.variants.length ? "From " : ""}${formatPeso(pricing.price)}`
                            : "Unavailable"}
                        </small>
                      </span>
                    </button>
                    {showPurchaseAction && (
                      <button
                        type="button"
                        className="lp-farm-search-add"
                        disabled={!pricing.available || cartPending}
                        aria-label={
                          item.variants.length
                            ? `Choose options for ${item.name}`
                            : `Add ${item.name} to basket`
                        }
                        onClick={(event) => {
                          const target = event.currentTarget;
                          if (item.variants.length || showShopNow) {
                            returnFocus.current = null;
                            setDialogState(false);
                          } else setSearchAdded(true);
                          if (item.variants.length) {
                            onOpenDetail(item, target, showShopNow);
                          } else {
                            onAdd(item, target, showShopNow);
                          }
                        }}
                      >
                        +
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="lp-farm-search-empty" role="status">
                <p style={textStyles.body}>
                  No matching items for "{searchQuery.trim()}". Try another keyword or jump to a
                  department:
                </p>
                <div className="lp-farm-search-pills">
                  {groups.map((group) => (
                    <a
                      key={group.groupKey}
                      href={`#${group.anchorId}`}
                      onClick={() => setDialogState(false)}
                    >
                      {group.label}
                    </a>
                  ))}
                </div>
              </div>
            )}
            {searchMatches.length > resultLimit && (
              <button
                type="button"
                className="lp-farm-primary"
                onClick={() => setResultLimit((limit) => limit + 24)}
              >
                Show more results ({searchMatches.length - resultLimit} left)
              </button>
            )}
          </div>
        </LandingDialogContent>
      </Dialog>
    </div>
  );
}
