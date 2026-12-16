import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import type {
  FarmMapPin,
  HeroComponent,
  LandingCatalogItem,
  LandingPageSection,
} from "@/types/landing-page";
import { useFarmEntrance } from "../motion/useFarmEntrance";
import {
  boundMarketItems,
  FARM_DEFAULT_ASSETS,
  farmCategoryAnchorId,
  farmKitchenAnchorId,
  kitchenTarget,
  type MarketBlock,
} from "./farm-market-frames";

function PinGlyph({ icon }: { icon?: FarmMapPin["icon"] }) {
  if (icon === "pig") {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        aria-hidden="true"
      >
        <path d="M5 16Q7 8 18 11l5-4 1 6 3 3h3v5l-6 2-1 4h-3l-1-3H11l-1 3H7l-1-6Q4 18 5 16c-4 1-4-5-1-4q2 1-1 3M23 17h.2" />
      </svg>
    );
  }
  if (icon === "fire") {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        aria-hidden="true"
      >
        <path d="M15 3C9 9 18 12 8 15l-1-5Q-2 28 16 29q15-1 10-18l-3 5Q23 9 15 3ZM16 19q-8 9 0 10 8-2 0-10Z" />
      </svg>
    );
  }
  if (icon === "sprout" || icon === "leaf") {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        aria-hidden="true"
      >
        <path d="M16 29Q16 15 7 13m9 8Q3 22 3 9q13 0 13 12Zm0-3Q14 5 29 4 29 17 16 18Zm0 5q0-8 8-13" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}

export function FarmHero({
  block,
  primaryHero,
  sections,
  catalogItems,
  headingStyle,
  bodyStyle,
  labelStyle,
}: {
  block: HeroComponent;
  primaryHero?: boolean;
  sections: LandingPageSection[];
  catalogItems: LandingCatalogItem[];
  headingStyle?: CSSProperties;
  bodyStyle?: CSSProperties;
  labelStyle?: CSSProperties;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [failedArt, setFailedArt] = useState<string>();
  useFarmEntrance(root, root, { scrollTravel: true });

  const c = block.content;
  const Heading = primaryHero ? "h1" : "h2";
  const desktopArt = c.media?.url || c.mediaUrl || FARM_DEFAULT_ASSETS.valley;
  const portraitArt =
    c.media?.mobileUrl ||
    (desktopArt === FARM_DEFAULT_ASSETS.valley ? FARM_DEFAULT_ASSETS.valleyPhone : desktopArt);
  const artKey = desktopArt + "|" + portraitArt;
  const artFailed = failedArt === artKey;
  const artAlt =
    c.media?.alt || "The farm, vegetable patch and kitchen in a valley lined with coconut palms";

  // Locate enabled OVERHEAD_MARKET catalog/menu block to resolve live category and rotisserie anchors.
  const marketBlock = sections
    .filter((section) => section.enabled)
    .flatMap((section) => section.components)
    .find(
      (component): component is MarketBlock =>
        component.enabled &&
        (component.type === "CATALOG" || component.type === "MENU") &&
        component.appearance?.cardLayout === "OVERHEAD_MARKET",
    );

  const bound = marketBlock ? boundMarketItems(marketBlock, catalogItems) : [];
  const activeCategoryIds = new Set(bound.map((item) => item.categoryId));
  const kitchenEnabled = marketBlock && kitchenTarget(marketBlock, bound);

  const pins = (c.mapPins ?? [])
    .map((pin) => {
      if (pin.target.kind === "CATEGORY") {
        if (!marketBlock || !activeCategoryIds.has(pin.target.categoryId)) return null;
        return {
          ...pin,
          href: `#${farmCategoryAnchorId(marketBlock.id, `id:${pin.target.categoryId}`)}`,
        };
      }
      if (pin.target.kind === "KITCHEN") {
        if (!marketBlock || !kitchenEnabled) return null;
        return { ...pin, href: `#${farmKitchenAnchorId(marketBlock.id)}` };
      }
      if (pin.target.kind === "SECTION") {
        const id = pin.target.sectionId;
        if (
          !sections.some(
            (section) => section.enabled && (section.id === id || section.anchor === id),
          )
        )
          return null;
        return { ...pin, href: `#${id}` };
      }
      return { ...pin, href: pin.target.url };
    })
    .filter((pin): pin is NonNullable<typeof pin> => Boolean(pin));

  // At large text sizes or with overlapping merchant coordinates, move links
  // below the illustration. Measure the unanimated layout to avoid flicker.
  const [pinList, setPinList] = useState(false);
  const signature = JSON.stringify(pins);
  useLayoutEffect(() => {
    const valley = root.current?.querySelector<HTMLElement>(".lp-farm-valley");
    if (!valley || artFailed || !signature) return;
    const anchors = [...valley.querySelectorAll<HTMLElement>(".lp-farm-pin")];
    function measure() {
      if (!valley?.clientWidth) return;
      const boxes = anchors.map((a) => ({
        left: a.offsetLeft - a.offsetWidth / 2,
        right: a.offsetLeft + a.offsetWidth / 2,
        top: a.offsetTop - a.offsetHeight - 24,
        bottom: a.offsetTop + 8,
      }));
      setPinList(
        boxes.some(
          (box, i) =>
            box.left < 1 ||
            box.right > valley.clientWidth - 1 ||
            box.top < valley.clientHeight * 0.2 ||
            box.bottom > valley.clientHeight ||
            boxes
              .slice(0, i)
              .some(
                (b) =>
                  box.left < b.right + 4 &&
                  box.right > b.left - 4 &&
                  box.top < b.bottom &&
                  box.bottom > b.top,
              ),
        ),
      );
    }
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(valley);
    for (const a of anchors) observer?.observe(a);
    return () => observer?.disconnect();
  }, [artFailed, signature]);

  // Split title on newline for the bold + vermilion italic editorial treatment.
  const titleLines = c.title.split("\n").filter(Boolean);

  const extraCopy = c.title.length > 40 || c.body || c.eyebrow || c.secondaryLabel;
  return (
    <>
      <div
        ref={root}
        data-farm-owned="hero"
        className={`lp-farm-hero ${artFailed ? "lp-farm-hero-art-failed" : ""} ${extraCopy ? "has-extra-copy" : ""} ${pinList ? "has-pin-list" : ""}`}
      >
        {!artFailed && (
          <>
            <div className="lp-farm-sky" aria-hidden="true" />
            <div className="lp-farm-valley">
              <picture>
                <source media="(max-width: 680px), (max-aspect-ratio: 1/1)" srcSet={portraitArt} />
                <img
                  src={desktopArt}
                  alt={artAlt}
                  loading={primaryHero ? "eager" : "lazy"}
                  fetchPriority={primaryHero ? "high" : "auto"}
                  onError={() => setFailedArt(artKey)}
                />
              </picture>
              <svg className="lp-farm-birds" aria-hidden="true" viewBox="0 0 150 90">
                <path d="M10 42q20-6 28 9 1-11 22-14-15 7-21 23-9-13-29-18M57 18q14-3 19 5 6-8 18-5-13 1-18 12-7-10-19-12M92 56q18-4 24 7 7-10 23-10-16 5-23 18-8-12-24-15" />
              </svg>
              {pins.map((pin) => (
                <a
                  key={pin.id}
                  className="lp-farm-pin"
                  href={pin.href}
                  style={
                    {
                      ...labelStyle,
                      "--pin-x": `${pin.x}%`,
                      "--pin-y": `${pin.y}%`,
                      "--pin-mx": `${pin.mobileX ?? pin.x}%`,
                      "--pin-my": `${pin.mobileY ?? pin.y}%`,
                    } as CSSProperties
                  }
                >
                  <PinGlyph icon={pin.icon} />
                  <span>{pin.label}</span>
                </a>
              ))}
            </div>
          </>
        )}
        <div className="lp-farm-hero-copy">
          {c.eyebrow && (
            <p className="lp-eyebrow" style={labelStyle}>
              {c.eyebrow}
            </p>
          )}
          <Heading style={headingStyle}>
            {titleLines.length > 1 ? (
              <>
                {titleLines[0]}
                <br />
                <em>{titleLines.slice(1).join(" ")}</em>
              </>
            ) : (
              c.title
            )}
          </Heading>
          {c.body && (
            <p className="lp-farm-hero-sub" style={bodyStyle}>
              {c.body}
            </p>
          )}
          {(c.primaryLabel || c.secondaryLabel) && (
            <div className="lp-farm-hero-actions">
              {c.primaryLabel && c.primaryUrl && (
                <a className="lp-farm-primary" href={c.primaryUrl} style={labelStyle}>
                  <span>{c.primaryLabel}</span>
                  <svg
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="M3 12h17m-7-7 7 7-7 7" />
                  </svg>
                </a>
              )}
              {c.secondaryLabel && c.secondaryUrl && (
                <a
                  className="lp-action lp-action-secondary"
                  href={c.secondaryUrl}
                  style={labelStyle}
                >
                  {c.secondaryLabel}
                </a>
              )}
            </div>
          )}
        </div>
      </div>
      {(artFailed || pinList) && pins.length > 0 && (
        <nav className="lp-farm-pin-fallback-row" aria-label="Farm destinations">
          {pins.map((pin) => (
            <a key={pin.id} className="lp-farm-pin" href={pin.href} style={labelStyle}>
              <PinGlyph icon={pin.icon} />
              <span>{pin.label}</span>
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
