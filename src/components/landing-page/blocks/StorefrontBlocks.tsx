import { useMotionValue, useMotionValueEvent } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CatalogDiscountPrice } from "@/components/CatalogDiscountPrice";
import { LandingDialogContent } from "@/components/landing-page/motion/LandingDialogContent";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { effectivePrice, useCatalogPricingClock } from "@/lib/catalog-discounts";
import pack from "@/lib/landing-page/assets.json";
import type { CartAddResult, StorefrontAddToCart } from "@/lib/landing-page/cart-add";
import {
  type LandingBackgroundState,
  landingThemeStyle,
  STOREFRONT_PORTAL_CLASS,
} from "@/lib/landing-page/theme";
import { landingTextStyles } from "@/lib/landing-page/typography";
import type {
  ActionTarget,
  BackgroundSettings,
  LandingCatalogItem,
  LandingGoal,
  LandingPageComponent,
  LandingPageSection,
  LandingPageTheme,
  MediaAsset,
  TemplateId,
} from "@/types/landing-page";
import { LandingBackground } from "../Background";
import { LandingIcon as Icon } from "../LandingIcon";
import {
  contrastingButtonText,
  LandingPageComponentView as LegacyBlock,
} from "../LegacyLandingRenderer";
import { BoutiqueHeading } from "../motion/BoutiqueHeading";
import { BoutiqueCollage, BoutiqueMedia } from "../motion/BoutiqueMotionScene";
import { DepthPlane, useLandingMotion } from "../motion/LandingMotion";
import {
  observeMotion,
  observeScroll,
  scrollGeometry,
  verticalRoot,
} from "../motion/motion-runtime";
import { useBoutiqueRacks } from "../motion/useBoutiqueRacks";
import { ResponsiveImage } from "../ResponsiveImage";
import { BoutiqueCabinet } from "./BoutiqueCabinet";
import { BoutiqueHero } from "./BoutiqueHero";
import { FarmHero } from "./FarmHero";
import { FarmMarketCatalog, FarmSunMark } from "./FarmMarketCatalog";
import {
  boundMarketItems,
  FARM_SEARCH_EVENT,
  farmCategoryAnchorId,
  farmCategoryGroupKey,
  farmDirectoryAnchorId,
  farmKitchenAnchorId,
  farmOrderAnchorId,
  kitchenTarget,
} from "./farm-market-frames";

export type StorefrontContext = {
  theme: LandingPageTheme;
  goal: LandingGoal;
  sections: LandingPageSection[];
  catalogItems: LandingCatalogItem[];
  cartCount?: number;
  cartPending?: boolean;
  onOpenCart?: () => void;
  onAdd?: StorefrontAddToCart;
  registerDialog?: (id: string, open: boolean) => void;
  templateId?: TemplateId;
  inlineOrder?: React.ReactNode;
  background?: BackgroundSettings;
  primaryHero?: boolean;
  onHighlight?: (key: string) => void;
  highlightKey?: string;
};
type Block = LandingPageComponent;
function focusDestination(id: string, opener: HTMLElement | null) {
  const root = opener?.closest(".lp-storefront");
  const destination = root
    ? [...root.querySelectorAll<HTMLElement>("[id]")].find((element) => element.id === id)
    : document.getElementById(id);
  if (!destination) return;
  destination.scrollIntoView?.({ block: "start" });
  const previous = destination.getAttribute("tabindex");
  if (previous === null) destination.setAttribute("tabindex", "-1");
  destination.focus({ preventScroll: true });
  if (previous === null)
    destination.addEventListener("blur", () => destination.removeAttribute("tabindex"), {
      once: true,
    });
}
function addMessage(item: LandingCatalogItem, result: CartAddResult) {
  if (result.acceptedQuantity > 0) {
    const count = result.acceptedQuantity;
    return `${count} ${count === 1 ? "item" : "items"} of ${item.name} added to cart${result.rejectionReason === "QUANTITY_LIMIT" ? "; quantity limit reached" : ""}`;
  }
  if (result.rejectionReason === "PENDING_SUBMISSION")
    return "Please wait for your order to finish before adding items.";
  if (result.rejectionReason === "QUANTITY_LIMIT")
    return "This item has reached the cart quantity limit.";
  return "This item or option is no longer available.";
}
export function hasStorefrontContent(block: Block) {
  switch (block.type) {
    case "FEATURES":
    case "SHOWCASE":
    case "FAQ":
      return block.content.items.length > 0;
    case "MEDIA_STORY":
      return block.content.frames.length > 0;
    case "TESTIMONIALS":
      return block.content.entries.some(
        (entry) =>
          entry.enabled &&
          typeof entry.quote === "string" &&
          entry.quote.trim() &&
          typeof entry.author === "string" &&
          entry.author.trim(),
      );
    case "GALLERY":
      return Boolean(block.content.media?.length || block.content.mediaUrls.length);
    default:
      return true;
  }
}
export function actionHref(target: ActionTarget) {
  return target.kind === "SECTION" ? `#${target.sectionId}` : target.url;
}
export function StorefrontAction({
  label,
  target,
  href,
  secondary = false,
  theme,
  textStyle,
}: {
  label?: string;
  target?: ActionTarget;
  href?: string;
  secondary?: boolean;
  theme: LandingPageTheme;
  textStyle?: React.CSSProperties;
}) {
  const url = target ? actionHref(target) : href;
  const { boutique } = useLandingMotion();
  if (!url || !label) return null;
  return (
    <a
      className={`lp-action${secondary ? " lp-action-secondary" : ""}${boutique ? " lp-lookbook-action" : ""}`}
      href={url}
      style={{
        ...textStyle,
        background: secondary || boutique ? "transparent" : theme.primaryColor,
        color: secondary
          ? "inherit"
          : `var(--lp-action-ink, ${contrastingButtonText(theme.primaryColor)})`,
        borderRadius:
          theme.buttonStyle === "PILL" ? "999px" : theme.buttonStyle === "SQUARE" ? "2px" : "8px",
      }}
    >
      {boutique ? (
        <>
          <span
            aria-hidden="true"
            className="lp-action-surface"
            data-lp-motion="surface"
            style={{ background: secondary ? "transparent" : theme.primaryColor }}
          />
          <span data-lp-motion="actionLabel">{label}</span>
          <span aria-hidden="true" data-lp-motion="icon">
            ↗
          </span>
        </>
      ) : (
        label
      )}
    </a>
  );
}
export function AssetImage({
  media,
  eager = false,
  className,
  motionKey,
  style,
  sizes = "(max-width:767px) 100vw, (max-width:1279px) 60vw, 800px",
}: {
  media: MediaAsset;
  eager?: boolean;
  className?: string;
  motionKey?: string;
  style?: React.CSSProperties;
  sizes?: string;
}) {
  const entry = Object.values(pack.assets).find((a) => a.url === media.url);
  const { boutique, owner } = useLandingMotion();
  const ratio = {
    AUTO: undefined,
    SQUARE: "1",
    PORTRAIT: "3 / 4",
    LANDSCAPE: "4 / 3",
    WIDE: "16 / 9",
  }[media.aspectRatio];
  const image = (
    <ResponsiveImage
      data-lp-motion={eager ? "heroMedia" : "media"}
      data-lp-motion-key={motionKey}
      mobileSrc={media.mobileUrl}
      className={className}
      src={media.url}
      alt={media.alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      width={entry?.width}
      height={entry?.height}
      srcSet={entry?.sources.map((s) => `${s.url} ${s.width}w`).join(", ")}
      sizes={sizes}
      style={{
        objectPosition: `${media.focalPoint.x * 100}% ${media.focalPoint.y * 100}%`,
        aspectRatio: ratio,
        ...style,
      }}
      onError={(e) => {
        e.currentTarget.classList.add("lp-image-failed");
      }}
    />
  );
  return boutique && owner !== "HERO" && owner !== "HEADER" ? (
    <BoutiqueMedia>{image}</BoutiqueMedia>
  ) : (
    image
  );
}
function mediaFromUrl(url: string, alt: string): MediaAsset {
  return { url, alt, focalPoint: { x: 0.5, y: 0.5 }, aspectRatio: "AUTO" };
}
function Rail({
  children,
  label,
  textStyle,
}: {
  children: React.ReactNode;
  label: string;
  textStyle?: React.CSSProperties;
}) {
  const root = useRef<HTMLElement>(null);
  return (
    <div className="lp-rail-shell">
      <div className="lp-rail-actions">
        <button
          style={textStyle}
          type="button"
          aria-label={`Previous ${label}`}
          onClick={() =>
            root.current?.scrollBy({
              left: -root.current.clientWidth * 0.8,
              behavior: matchMedia("(prefers-reduced-motion:reduce)").matches
                ? "instant"
                : "smooth",
            })
          }
        >
          ←
        </button>
        <button
          style={textStyle}
          type="button"
          aria-label={`Next ${label}`}
          onClick={() =>
            root.current?.scrollBy({
              left: root.current.clientWidth * 0.8,
              behavior: matchMedia("(prefers-reduced-motion:reduce)").matches
                ? "instant"
                : "smooth",
            })
          }
        >
          →
        </button>
      </div>
      <section
        ref={root}
        className="lp-rail"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The scroll region needs keyboard focus for its arrow-key navigation.
        tabIndex={0}
        aria-label={label}
        onKeyDown={(event) => {
          if (
            event.target !== event.currentTarget ||
            !["ArrowLeft", "ArrowRight"].includes(event.key)
          )
            return;
          event.preventDefault();
          root.current?.scrollBy({
            left: (event.key === "ArrowRight" ? 1 : -1) * root.current.clientWidth * 0.8,
            behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "instant" : "smooth",
          });
        }}
      >
        {children}
      </section>
    </div>
  );
}
function Header({
  block,
  context,
}: {
  block: Extract<Block, { type: "HEADER" }>;
  context: StorefrontContext;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const destination = useRef<string | null>(null);
  useEffect(
    () => () => context.registerDialog?.(`menu:${block.id}`, false),
    [context.registerDialog, block.id],
  );
  function setMenuOpen(next: boolean) {
    context.registerDialog?.(`menu:${block.id}`, next);
    setOpen(next);
  }
  const c = block.content;
  const textStyles = landingTextStyles(block);
  const { farmMarket } = useLandingMotion();
  const headerRef = useRef<HTMLElement>(null);
  const [activeAnchor, setActiveAnchor] = useState<string>();
  useLayoutEffect(() => {
    const header = headerRef.current;
    const root = header?.closest<HTMLElement>(".lp-storefront");
    if (!farmMarket || !header || !root) return;
    const measure = () =>
      root.style.setProperty("--farm-header-height", `${header.offsetHeight + 1}px`);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(header);
    const scroller = verticalRoot(header);
    const stopTracking = observeScroll(header, scroller, () => {
      const rect = header.getBoundingClientRect();
      const bottom =
        scroller === document.scrollingElement
          ? innerHeight
          : scroller.getBoundingClientRect().bottom;
      const line = rect.bottom + (bottom - rect.bottom) * 0.35;
      const current = [...root.querySelectorAll<HTMLElement>("[data-farm-owned]")].find((scene) => {
        const bounds = scene.getBoundingClientRect();
        return bounds.top <= line && bounds.bottom > line;
      });
      setActiveAnchor(
        current?.dataset.farmOwned === "spit" ? current.nextElementSibling?.id : current?.id,
      );
    });
    return () => {
      stopTracking();
      observer?.disconnect();
      root.style.removeProperty("--farm-header-height");
    };
  }, [farmMarket]);
  const hasCollection = context.sections.some(
    (section) =>
      section.enabled &&
      section.components.some(
        (item) => item.enabled && (item.type === "CATALOG" || item.type === "MENU"),
      ),
  );
  if (farmMarket) {
    const marketBlock = context.sections
      .filter((section) => section.enabled)
      .flatMap((section) => section.components)
      .find(
        (component): component is Extract<Block, { type: "CATALOG" | "MENU" }> =>
          component.enabled &&
          (component.type === "CATALOG" || component.type === "MENU") &&
          component.appearance?.cardLayout === "OVERHEAD_MARKET",
      );
    const dynamicLinks: Array<{ label: string; href: string; anchorId?: string }> = [];
    if (marketBlock) {
      const boundItems = boundMarketItems(marketBlock, context.catalogItems);
      if (boundItems.length && marketBlock.appearance?.showDirectory !== false) {
        const anchorId = farmDirectoryAnchorId(marketBlock.id);
        dynamicLinks.push({ label: "Market", href: "#" + anchorId, anchorId });
      }
      const seen = new Set<string>();
      for (const item of boundItems) {
        const key = farmCategoryGroupKey(item);
        if (seen.has(key)) continue;
        seen.add(key);
        const anchorId = farmCategoryAnchorId(marketBlock.id, key);
        dynamicLinks.push({
          label: item.category || "Collection",
          href: `#${anchorId}`,
          anchorId,
        });
      }
      if (kitchenTarget(marketBlock, boundItems)) {
        const kitchenAnchor = farmKitchenAnchorId(marketBlock.id);
        dynamicLinks.push({ label: "Lechon", href: `#${kitchenAnchor}`, anchorId: kitchenAnchor });
      }
    }
    const hasItems = dynamicLinks.length > 0;
    const desktopLinks =
      dynamicLinks.length > 0
        ? dynamicLinks.filter(
            (link) => link.anchorId !== farmKitchenAnchorId(marketBlock?.id ?? ""),
          )
        : c.navigation.map((a) => ({
            label: a.label,
            href: actionHref(a.target),
            anchorId: a.target.kind === "SECTION" ? a.target.sectionId : undefined,
          }));
    const drawerLinks =
      dynamicLinks.length > 0
        ? dynamicLinks
        : c.navigation.map((a) => ({
            label: a.label,
            href: actionHref(a.target),
            anchorId: a.target.kind === "SECTION" ? a.target.sectionId : undefined,
          }));
    return (
      <header
        ref={headerRef}
        className={`lp-farm-header${desktopLinks.length > 4 || desktopLinks.reduce((n, l) => n + l.label.length, 0) > 48 || c.brand.length > 24 ? " is-compact" : ""}`}
        data-farm-owned="header"
      >
        <a
          className="lp-farm-brand"
          href={`#${context.sections.find((s) => s.enabled)?.id ?? block.id}`}
          aria-label={`${c.brand} home`}
        >
          {c.logo ? (
            <AssetImage media={c.logo} eager />
          ) : (
            <>
              <FarmSunMark />
              <span>
                <span style={textStyles.heading}>{c.brand}</span>
                {c.tagline && <small style={textStyles.body}>{c.tagline}</small>}
              </span>
            </>
          )}
        </a>
        {desktopLinks.length > 0 && (
          <nav className="lp-farm-nav" aria-label="Market departments">
            {desktopLinks.map((link) => (
              <a
                style={textStyles.label}
                key={`${link.href}:${link.label}`}
                href={link.href}
                aria-current={
                  activeAnchor && activeAnchor === link.anchorId ? "location" : undefined
                }
              >
                {link.label}
              </a>
            ))}
          </nav>
        )}
        <div className="lp-farm-tools">
          {c.messagingUrl && (
            <a className="lp-farm-icon-btn" href={c.messagingUrl} aria-label="Message the merchant">
              <Icon icon="solar:chat-round-linear" />
            </a>
          )}
          {c.showSearch && (marketBlock ? hasItems : hasCollection) && (
            <button
              style={textStyles.label}
              type="button"
              className="lp-farm-icon-btn"
              aria-label="Search market"
              onClick={() => {
                if (marketBlock) {
                  window.dispatchEvent(
                    new CustomEvent(FARM_SEARCH_EVENT, { detail: { blockId: marketBlock.id } }),
                  );
                } else {
                  const search = document.querySelector<HTMLInputElement>(
                    ".lp-storefront [data-lp-search]",
                  );
                  search?.scrollIntoView({ block: "center" });
                  search?.focus();
                }
              }}
            >
              <Icon icon="solar:magnifer-linear" />
            </button>
          )}
          {c.showCart && context.goal === "SHOP" && context.onOpenCart && (
            <button
              style={textStyles.label}
              type="button"
              className="lp-farm-basket-btn"
              onClick={(event) => {
                if (
                  marketBlock &&
                  context.inlineOrder &&
                  marketBlock.appearance?.orderPresentation === "INLINE_SUMMARY"
                ) {
                  focusDestination(farmOrderAnchorId(marketBlock.id), event.currentTarget);
                } else context.onOpenCart?.();
              }}
              aria-label={`Open basket, ${context.cartCount ?? 0} items`}
            >
              <Icon icon="solar:bag-4-linear" />
              <span>Basket</span>
              <b>{context.cartCount ?? 0}</b>
            </button>
          )}
          {drawerLinks.length > 0 && (
            <button
              style={textStyles.label}
              type="button"
              className="lp-farm-icon-btn lp-farm-menu-btn"
              aria-label="Open navigation"
              onClick={(event) => {
                opener.current = event.currentTarget;
                setMenuOpen(true);
              }}
            >
              ☰
            </button>
          )}
        </div>
        <Dialog open={open} onOpenChange={setMenuOpen}>
          <LandingDialogContent
            className={`${STOREFRONT_PORTAL_CLASS} lp-template-${context.templateId ?? "custom"}`}
            style={landingThemeStyle(context.theme)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (destination.current) focusDestination(destination.current, opener.current);
              else if (opener.current?.isConnected) opener.current.focus();
              destination.current = null;
            }}
          >
            <DialogTitle style={textStyles.heading}>{c.brand}</DialogTitle>
            <DialogDescription style={textStyles.body}>
              {c.tagline || "Explore the market"}
            </DialogDescription>
            <nav className="lp-drawer-nav" aria-label="Mobile navigation">
              {drawerLinks.map((link) => (
                <a
                  style={textStyles.label}
                  key={`${link.href}:${link.label}`}
                  href={link.href}
                  onClick={(event) => {
                    if (link.anchorId) {
                      event.preventDefault();
                      destination.current = link.anchorId;
                    }
                    setMenuOpen(false);
                  }}
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </LandingDialogContent>
        </Dialog>
      </header>
    );
  }
  return (
    <header className="lp-header">
      {c.navigation.length > 0 && (
        <button
          style={textStyles.label}
          type="button"
          className="lp-icon-button lp-menu"
          aria-label="Open navigation"
          onClick={(event) => {
            opener.current = event.currentTarget;
            setMenuOpen(true);
          }}
        >
          ☰
        </button>
      )}
      <a
        data-lp-motion="heading"
        className="lp-brand"
        href={`#${context.sections.find((s) => s.enabled)?.id ?? block.id}`}
        aria-label={`${c.brand} home`}
      >
        {c.logo ? (
          <AssetImage media={c.logo} eager />
        ) : (
          <span style={textStyles.heading}>{c.brand}</span>
        )}
        {c.tagline && (
          <small data-lp-motion="copy" style={textStyles.body}>
            {c.tagline}
          </small>
        )}
      </a>
      <nav data-lp-motion="action" className="lp-desktop-nav" aria-label="Main navigation">
        {c.navigation.map((a) => (
          <a
            style={textStyles.label}
            key={`${actionHref(a.target)}:${a.label}`}
            href={actionHref(a.target)}
          >
            {a.label}
          </a>
        ))}
      </nav>
      <div data-lp-motion="action" className="lp-header-utilities">
        {c.messagingUrl && (
          <a className="lp-icon-button" href={c.messagingUrl} aria-label="Message the merchant">
            <Icon icon="solar:chat-round-linear" />
          </a>
        )}
        {c.showSearch &&
          context.sections.some(
            (section) =>
              section.enabled &&
              section.components.some(
                (item) => item.enabled && (item.type === "CATALOG" || item.type === "MENU"),
              ),
          ) && (
            <button
              style={textStyles.label}
              type="button"
              className="lp-icon-button"
              aria-label="Search collection"
              onClick={() => {
                const search = document.querySelector<HTMLInputElement>(
                  ".lp-storefront [data-lp-search]",
                );
                search?.scrollIntoView({ block: "center" });
                search?.focus();
              }}
            >
              <Icon icon="solar:magnifer-linear" />
            </button>
          )}
        {c.showCart && context.goal === "SHOP" && context.onOpenCart && (
          <button
            style={textStyles.label}
            type="button"
            className="lp-icon-button"
            onClick={context.onOpenCart}
            aria-label={`Open cart, ${context.cartCount ?? 0} items`}
          >
            <Icon icon="solar:bag-4-linear" />
            <span style={textStyles.label}>{context.cartCount ?? 0}</span>
          </button>
        )}
      </div>
      <Dialog open={open} onOpenChange={setMenuOpen}>
        <LandingDialogContent
          className={`${STOREFRONT_PORTAL_CLASS} lp-template-${context.templateId ?? "custom"}`}
          style={landingThemeStyle(context.theme)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (destination.current) focusDestination(destination.current, opener.current);
            else if (opener.current?.isConnected) opener.current.focus();
            destination.current = null;
          }}
        >
          <DialogTitle data-lp-motion="heading" style={textStyles.heading}>
            {c.brand}
          </DialogTitle>
          <DialogDescription data-lp-motion="copy" style={textStyles.body}>
            Explore this collection
          </DialogDescription>
          <nav data-lp-motion="action" className="lp-drawer-nav" aria-label="Mobile navigation">
            {c.navigation.map((a) => (
              <a
                style={textStyles.label}
                key={`${actionHref(a.target)}:${a.label}`}
                href={actionHref(a.target)}
                onClick={(event) => {
                  if (a.target.kind === "SECTION") {
                    event.preventDefault();
                    destination.current = a.target.sectionId;
                  }
                  setMenuOpen(false);
                }}
              >
                {a.label}
              </a>
            ))}
          </nav>
        </LandingDialogContent>
      </Dialog>
      {c.action && (
        <StorefrontAction {...c.action} theme={context.theme} textStyle={textStyles.label} />
      )}
    </header>
  );
}
function Hero({
  block,
  context,
}: {
  block: Extract<Block, { type: "HERO" }>;
  context: StorefrontContext;
}) {
  const c = block.content;
  const textStyles = landingTextStyles(block);
  const layout = block.appearance?.layout ?? "LEGACY";
  const Heading = context.primaryHero ? "h1" : "h2";
  const { off, preset, boutique, farmMarket } = useLandingMotion();
  const backgroundKey = JSON.stringify(context.background ?? null);
  const activeBackground = useRef({ key: backgroundKey, revision: 0 });
  if (activeBackground.current.key !== backgroundKey)
    activeBackground.current = {
      key: backgroundKey,
      revision: activeBackground.current.revision + 1,
    };
  const backgroundRevision = activeBackground.current.revision;
  const initialBackgroundState: LandingBackgroundState =
    !context.background ||
    context.background.mode === "COLOR" ||
    (context.background.mode === "IMAGE" && !context.background.image?.url) ||
    (context.background.mode === "THREE_D" && !context.background.threeD)
      ? "fallback"
      : "loading";
  const [visual, setVisual] = useState<{ revision: number; state: LandingBackgroundState }>({
    revision: backgroundRevision,
    state: initialBackgroundState,
  });
  const backgroundState =
    visual.revision === backgroundRevision ? visual.state : initialBackgroundState;
  const onVisualStateChange = (state: LandingBackgroundState) => {
    if (activeBackground.current.revision === backgroundRevision)
      setVisual({ revision: backgroundRevision, state });
  };
  const layers = c.layers ?? [];
  const media = c.media ?? (c.mediaUrl ? mediaFromUrl(c.mediaUrl, c.title) : undefined);
  const actions = (
    <div data-lp-motion="action" className="lp-actions">
      <StorefrontAction
        label={c.primaryLabel}
        href={c.primaryUrl}
        theme={context.theme}
        textStyle={textStyles.label}
      />
      <StorefrontAction
        label={c.secondaryLabel}
        href={c.secondaryUrl}
        theme={context.theme}
        textStyle={textStyles.label}
        secondary
      />
    </div>
  );
  if (layout === "LANDSCAPE_BANNER" && farmMarket)
    return (
      <FarmHero
        block={block}
        primaryHero={context.primaryHero}
        sections={context.sections}
        catalogItems={context.catalogItems}
        headingStyle={textStyles.heading}
        bodyStyle={textStyles.body}
        labelStyle={textStyles.label}
      />
    );
  if (layout === "PHOTO_STRIP" && boutique)
    return (
      <BoutiqueHero
        key={JSON.stringify(c.stripMedia?.map((asset) => asset.url))}
        flow={c.title.length > 75 || (c.body?.length ?? 0) > 240}
        identity={block.id}
        title={c.title}
        images={(c.stripMedia ?? []).map((asset, i) => (
          <AssetImage
            key={asset.url}
            media={asset}
            eager={context.primaryHero && i === 0}
            sizes="(max-width:767px) 60vw, 30vw"
          />
        ))}
        background={
          context.background ? (
            <LandingBackground settings={context.background} eager={context.primaryHero} />
          ) : undefined
        }
      >
        <div className="lp-lookbook-title">
          {c.eyebrow && (
            <p data-lp-motion="eyebrow" className="lp-eyebrow" style={textStyles.label}>
              {c.eyebrow}
            </p>
          )}
          <BoutiqueHeading as={Heading} style={textStyles.heading}>
            {c.title}
          </BoutiqueHeading>
        </div>
        {c.body && (
          <p data-lp-motion="copy" style={textStyles.body}>
            {c.body}
          </p>
        )}
        {actions}
      </BoutiqueHero>
    );
  if (layout === "PHOTO_STRIP")
    return (
      <div className="lp-boutique-hero">
        <section
          className="lp-strip"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: This horizontal image strip must be focusable for native keyboard scrolling.
          tabIndex={0}
          aria-label="Featured collection images"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, c.stripMedia?.length ?? 0)}, minmax(0,1fr))`,
          }}
        >
          {(c.stripMedia ?? []).map((media, i) => (
            <AssetImage
              // biome-ignore lint/suspicious/noArrayIndexKey: Media may repeat and the schema has no entry ID.
              key={i}
              media={media}
              eager={context.primaryHero && i === 0}
              sizes="(max-width:767px) 76vw, 25vw"
            />
          ))}
        </section>
        <div
          data-lp-motion="copy"
          className={`lp-promo lp-promo-${block.appearance?.panelPlacement ?? "OVERLAP"} ${backgroundState !== "ready" ? "lp-hero-flat" : ""}`}
          data-background-state={backgroundState}
        >
          <LandingBackground
            settings={context.background}
            eager={context.primaryHero}
            onVisualStateChange={onVisualStateChange}
          />
          <div className="lp-hero-copy">
            <p style={textStyles.label} data-lp-motion="eyebrow" className="lp-eyebrow">
              {c.eyebrow}
            </p>
            <Heading data-lp-motion="heading" style={textStyles.heading}>
              {c.title}
            </Heading>
            {c.body && (
              <p data-lp-motion="copy" style={textStyles.body}>
                {c.body}
              </p>
            )}
            {actions}
          </div>
        </div>
      </div>
    );
  return (
    <div
      className={`lp-hero lp-hero-${layout.toLowerCase()} ${backgroundState !== "ready" ? "lp-hero-flat" : ""}`}
      data-background-state={backgroundState}
    >
      <LandingBackground
        settings={context.background}
        eager={context.primaryHero}
        onVisualStateChange={onVisualStateChange}
      />
      <div className="lp-hero-copy">
        <p style={textStyles.label} data-lp-motion="eyebrow" className="lp-eyebrow">
          {c.eyebrow}
        </p>
        <Heading data-lp-motion="heading" style={textStyles.heading}>
          {c.title}
        </Heading>
        {c.body && (
          <p data-lp-motion="copy" style={textStyles.body}>
            {c.body}
          </p>
        )}
        {actions}
        {layout === "LANDSCAPE_BANNER" && c.missionText && (
          <p style={textStyles.body} data-lp-motion="copy" className="lp-mission">
            {c.missionText}
          </p>
        )}
      </div>
      {(media || layers.length > 0) && (
        <div className="lp-hero-media">
          {media && (
            <AssetImage media={media} eager={context.primaryHero} className="lp-main-image" />
          )}
          {layers.map((l, i) => (
            <DepthPlane
              key={l.id}
              depth={
                off || preset !== "PARALLAX"
                  ? 0
                  : (l.depth === "FOREGROUND" ? 32 : 18) *
                    (block.motion?.intensity === "STANDARD" ? 1 : 0.65)
              }
              className={`lp-layer lp-layer-${l.depth.toLowerCase()} lp-layer-${i}`}
            >
              <AssetImage
                media={l.media}
                eager={context.primaryHero}
                sizes={
                  l.depth === "FOREGROUND"
                    ? "(max-width:767px) 50vw, 25vw"
                    : "(max-width:767px) 90vw, 50vw"
                }
              />
            </DepthPlane>
          ))}
        </div>
      )}
    </div>
  );
}
function MediaStory({
  block,
  context,
}: {
  block: Extract<Block, { type: "MEDIA_STORY" }>;
  context: StorefrontContext;
}) {
  const textStyles = landingTextStyles(block);
  const [active, setActive] = useState(0);
  const manualScroll = useRef<number | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const { off, small, preset, replay } = useLandingMotion();
  const frames = block.content.frames;
  const layout = block.appearance?.layout ?? "STORY";
  const staticMedia = off || small;
  const stacked = off || small;
  const sticky = preset === "STICKY_STORY" && !off && !small && frames.length > 1;
  const storyProgress = useMotionValue(0);
  useEffect(() => {
    const anchor = root.current;
    if (!sticky || !anchor) return;
    const scroller = verticalRoot(anchor);
    let stopScroll: (() => void) | undefined;
    const stopVisibility = observeMotion(anchor, (visible) => {
      stopScroll?.();
      stopScroll = visible
        ? observeScroll(anchor, scroller, () => {
            const { top, size, viewport, position } = scrollGeometry(anchor, scroller);
            const distance = Math.max(1, size - viewport);
            storyProgress.set(Math.min(1, Math.max(0, (position - top) / distance)));
          })
        : undefined;
    });
    return () => {
      stopVisibility();
      stopScroll?.();
    };
  }, [sticky, storyProgress]);
  useEffect(() => {
    if (!replay) return;
    manualScroll.current = undefined;
    setActive(0);
  }, [replay]);
  useMotionValueEvent(storyProgress, "change", (progress) => {
    if (manualScroll.current !== undefined && Math.abs(manualScroll.current - progress) < 0.035)
      return;
    manualScroll.current = undefined;
    if (sticky)
      setActive(Math.min(frames.length - 1, Math.floor(Math.max(0, progress) * frames.length)));
  });
  const contact = context.sections.find(
    (s) => s.enabled && s.components.some((c) => c.enabled && c.type === "CONTACT"),
  );
  if (!frames.length) return null;
  return (
    <div
      ref={root}
      style={
        sticky
          ? ({
              "--lp-story-travel": `${Math.min(180, 104 + frames.length * 18)}svh`,
            } as React.CSSProperties)
          : undefined
      }
      className={`lp-story lp-story-${layout.toLowerCase()} ${sticky ? "lp-story-sticky" : ""} ${stacked ? "lp-story-stacked" : ""}`}
    >
      <div className="lp-story-inner">
        <div className="lp-story-copy">
          <p style={textStyles.label} data-lp-motion="eyebrow" className="lp-eyebrow">
            {layout === "LOOKBOOK"
              ? "Explore the details"
              : layout === "PORTAL"
                ? "A new perspective"
                : ""}
          </p>
          <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
            {block.content.heading}
          </BoutiqueHeading>
          <p data-lp-motion="copy" style={textStyles.body}>
            {block.content.body}
          </p>
          {block.content.action && (
            <span data-lp-motion="action" className="inline-block">
              <StorefrontAction
                {...block.content.action}
                theme={context.theme}
                textStyle={textStyles.label}
              />
            </span>
          )}
          {!stacked && (
            <fieldset
              data-lp-motion="action"
              className="lp-frame-choices"
              aria-label="Story images"
            >
              {frames.map((f, i) => (
                <button
                  style={textStyles.label}
                  type="button"
                  key={f.id}
                  aria-pressed={active === i}
                  onClick={() => {
                    manualScroll.current = storyProgress.get();
                    setActive(i);
                    if (f.catalogRef)
                      context.onHighlight?.(`${f.catalogRef.sourceType}:${f.catalogRef.sourceId}`);
                  }}
                >
                  {f.caption || `View ${i + 1}`}
                </button>
              ))}
            </fieldset>
          )}
          {sticky && contact && (
            <a style={textStyles.label} className="lp-skip" href={`#${contact.id}`}>
              Skip to contact ↓
            </a>
          )}
        </div>
        {stacked ? (
          <div className="lp-story-frames">
            {frames.map((frame) => (
              <figure data-lp-motion="card" data-lp-motion-key={frame.id} key={frame.id}>
                <div className="lp-story-images">
                  <AssetImage media={frame.media} />
                </div>
                {frame.caption && (
                  <figcaption data-lp-motion="copy" style={textStyles.body}>
                    {frame.caption}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        ) : (
          <figure className="lp-story-active">
            <div className="lp-story-images">
              <AssetImage
                key={frames[active]?.id}
                motionKey={frames[active]?.id}
                media={frames[active]?.media ?? frames[0]!.media}
              />
              {layout === "PORTAL" && frames[1] && active === 0 && !staticMedia && (
                <div className="lp-portal-plane" data-lp-motion="portal">
                  <AssetImage media={frames[1].media} />
                </div>
              )}
            </div>
            {frames[active]?.caption && (
              <figcaption key={frames[active].id} data-lp-motion="copy" style={textStyles.body}>
                {frames[active].caption}
              </figcaption>
            )}
          </figure>
        )}
      </div>
    </div>
  );
}
function cabinetCategory(item: LandingCatalogItem) {
  return item.categoryId
    ? `id:${item.categoryId}`
    : item.category
      ? `name:${item.category}`
      : "uncategorized";
}

function Catalog({
  block,
  context,
}: {
  block: Extract<Block, { type: "CATALOG" | "MENU" }>;
  context: StorefrontContext;
}) {
  const { boutique: lookbook, off: rackMotionOff, replay: rackReplay } = useLandingMotion();
  const cabinet = lookbook && block.type === "CATALOG";
  const textStyles = landingTextStyles(block);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [displayedCategory, setDisplayedCategory] = useState("");
  const [cabinetSelections, setCabinetSelections] = useState(() => new Map<string, string>());
  const [limit, setLimit] = useState(24);
  const [detail, setDetail] = useState<LandingCatalogItem>();
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [shop, setShop] = useState(false);
  const [notice, setNotice] = useState("");
  const opener = useRef<HTMLElement | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const catalogRoot = useRef<HTMLDivElement>(null);
  const closeAction = useRef<"restore" | "cart" | "contact">("restore");
  useEffect(
    () => () => {
      opener.current?.removeAttribute("data-lp-detail-opener");
      context.registerDialog?.(`details:${block.id}`, false);
    },
    [context.registerDialog, block.id],
  );
  const bound = boundMarketItems(block, context.catalogItems);
  const now = useCatalogPricingClock(bound.map((i) => i.discount));
  const categories = new Map<string, string>();
  if (cabinet) {
    for (const item of bound) categories.set(cabinetCategory(item), item.category || "Collection");
  } else {
    for (const item of bound) if (item.category) categories.set(item.category, item.category);
  }
  const activeCategory = categories.has(category) ? category : "";
  const shownCategory =
    cabinet && categories.has(displayedCategory)
      ? displayedCategory
      : cabinet
        ? ""
        : activeCategory;
  useEffect(() => {
    if (category && !activeCategory) setCategory("");
  }, [category, activeCategory]);
  const shown = bound.filter(
    (i) =>
      (!shownCategory || (cabinet ? cabinetCategory(i) : i.category) === shownCategory) &&
      `${i.name} ${i.description} ${i.category ?? ""} ${i.variants.map((v) => `${v.name} ${v.attributes.map((a) => `${a.name} ${a.value}`).join(" ")}`).join(" ")}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const highlightedItem = cabinet
    ? bound.find((item) => item.key === context.highlightKey)
    : undefined;
  const highlightedCategory = highlightedItem && cabinetCategory(highlightedItem);
  const highlightedKey = highlightedItem?.key;
  useEffect(() => {
    if (highlightedCategory && highlightedKey) {
      setCabinetSelections((previous) =>
        new Map(previous).set(highlightedCategory, highlightedKey),
      );
    }
  }, [highlightedCategory, highlightedKey]);
  const appearance = block.appearance;
  const overheadMarket = appearance?.cardLayout === "OVERHEAD_MARKET";
  const boutique = appearance?.cardLayout === "BOUTIQUE";
  const firstOverheadId = overheadMarket
    ? context.sections
        .filter((s) => s.enabled)
        .flatMap((s) => s.components)
        .find(
          (c) =>
            c.enabled &&
            (c.type === "CATALOG" || c.type === "MENU") &&
            c.appearance?.cardLayout === "OVERHEAD_MARKET",
        )?.id
    : undefined;
  const rail =
    appearance?.layout === "RAIL" ||
    (!appearance?.layout && !boutique && block.content.displayMode === "HORIZONTAL");
  const current = detail ? bound.find((i) => i.key === detail.key) : undefined;
  const variant = current?.variants.find((v) => v.variantId === variantId);
  useEffect(() => {
    if (variantId && !variant?.isAvailable) setVariantId("");
  }, [variantId, variant?.isAvailable]);
  const enabled = context.goal === "SHOP" && Boolean(context.onAdd);
  const showPurchaseAction =
    enabled && (appearance?.showAddToCart !== false || appearance?.showShopNow === true);
  const contact = context.sections.find(
    (s) => s.enabled && s.components.some((c) => c.type === "CONTACT" && c.enabled),
  );
  function open(item: LandingCatalogItem, element: HTMLElement, shopNow = false) {
    opener.current?.removeAttribute("data-lp-detail-opener");
    opener.current = element;
    element.setAttribute("data-lp-detail-opener", "");
    closeAction.current = "restore";
    setNotice("");
    context.registerDialog?.(`details:${block.id}`, true);
    setDetail(item);
    setVariantId("");
    setQuantity(1);
    setShop(shopNow);
  }
  function closeDetail() {
    context.registerDialog?.(`details:${block.id}`, false);
    setDetail(undefined);
  }
  function add(item: LandingCatalogItem, element: HTMLElement, shopNow = false) {
    if (item.variants.length) {
      open(item, element, shopNow);
      return;
    }
    const result = context.onAdd?.(item, undefined, 1, shopNow);
    if (result) setNotice(addMessage(item, result));
  }
  const renderCard = (item: LandingCatalogItem) => {
    const purchasable = item.variants.filter((v) => v.isAvailable);
    const available = item.isAvailable && (!item.variants.length || purchasable.length > 0);
    const lowest = [...purchasable].sort(
      (a, b) => effectivePrice(a, now, item.discount) - effectivePrice(b, now, item.discount),
    )[0];
    return (
      <article
        data-lp-motion="card"
        key={item.key}
        data-lp-motion-key={item.key}
        id={`product-${item.sourceId}`}
        className={`lp-product ${context.highlightKey === item.key ? "lp-product-highlighted" : ""} ${boutique ? "lp-product-boutique" : ""} ${appearance?.cardLayout === "COMPACT" ? "lp-product-compact" : ""}`}
      >
        <div className="lp-product-image">
          {item.mediaUrls[0] && <AssetImage media={mediaFromUrl(item.mediaUrls[0], item.name)} />}
        </div>
        <div data-lp-motion="copy" className="lp-product-info">
          <p style={textStyles.label} data-lp-motion="eyebrow" className="lp-eyebrow">
            {item.category}
          </p>
          {cabinet ? (
            <h3 style={textStyles.heading}>{item.name}</h3>
          ) : (
            <BoutiqueHeading as="h3" data-lp-motion="heading" style={textStyles.heading}>
              {item.name}
            </BoutiqueHeading>
          )}
          {item.description && !boutique && (
            <p data-lp-motion="copy" style={textStyles.body}>
              {item.description}
            </p>
          )}
          {available && (
            <CatalogDiscountPrice
              typography={textStyles}
              now={now}
              liveCountdown
              from={item.variants.length > 0}
              pricing={
                lowest
                  ? {
                      ...lowest,
                      discount: item.discount,
                    }
                  : item
              }
            />
          )}
          {!available && (
            <p data-lp-motion="copy" style={textStyles.body}>
              Currently unavailable
            </p>
          )}
        </div>
        <div data-lp-motion="action" className="lp-product-actions">
          {showPurchaseAction ? (
            <button
              style={textStyles.label}
              type="button"
              className="lp-action"
              disabled={!available || context.cartPending}
              onClick={(event) => add(item, event.currentTarget, appearance?.showShopNow === true)}
            >
              {item.variants.length ? "Choose options" : (appearance?.addLabel ?? "Add to cart")}
            </button>
          ) : appearance?.showQuickView !== false ? (
            <button
              style={textStyles.label}
              type="button"
              className="lp-action lp-action-secondary"
              onClick={(event) => open(item, event.currentTarget)}
            >
              View details
            </button>
          ) : null}
        </div>
      </article>
    );
  };
  const cabinetGroups = new Map<string, LandingCatalogItem[]>();
  if (cabinet)
    for (const item of shown) {
      const key = cabinetCategory(item);
      const group = cabinetGroups.get(key);
      if (group) group.push(item);
      else cabinetGroups.set(key, [item]);
    }
  const rackLayout = JSON.stringify([shownCategory, ...cabinetGroups.keys()]);
  const replaceRacks = useBoutiqueRacks(catalogRoot, rackLayout);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Resubmit the pending filter after the rack controller is reset.
  useLayoutEffect(() => {
    if (!cabinet) return;
    replaceRacks(
      displayedCategory === activeCategory ? undefined : () => setDisplayedCategory(activeCategory),
    );
  }, [
    cabinet,
    displayedCategory,
    activeCategory,
    replaceRacks,
    rackLayout,
    rackMotionOff,
    rackReplay,
  ]);
  const quickViewDialog = (
    <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && closeDetail()}>
      <LandingDialogContent
        className={`max-w-3xl ${STOREFRONT_PORTAL_CLASS} lp-template-${context.templateId ?? "custom"}`}
        style={landingThemeStyle(context.theme)}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const element = opener.current;
          element?.removeAttribute("data-lp-detail-opener");
          if (closeAction.current === "contact" && contact) focusDestination(contact.id, element);
          else if (closeAction.current === "restore") {
            if (element?.isConnected && !element.matches(":disabled")) element.focus();
            else
              (
                searchInput.current ??
                catalogRoot.current
                  ?.closest(".lp-storefront")
                  ?.querySelector<HTMLButtonElement>('[aria-label="Search market"]')
              )?.focus();
          }
          opener.current = null;
          closeAction.current = "restore";
        }}
      >
        <DialogTitle data-lp-motion="heading" style={textStyles.heading}>
          {current?.name ?? "Item unavailable"}
        </DialogTitle>
        <DialogDescription data-lp-motion="copy" style={textStyles.body}>
          {current?.description || "Product details and available options."}
        </DialogDescription>
        {current ? (
          <div className="lp-quick-view">
            {current.mediaUrls[0] && (
              <AssetImage media={mediaFromUrl(current.mediaUrls[0], current.name)} />
            )}
            <div data-lp-motion="copy">
              {current.isAvailable &&
              (!current.variants.length || current.variants.some((v) => v.isAvailable)) ? (
                <CatalogDiscountPrice
                  typography={textStyles}
                  now={now}
                  liveCountdown
                  from={current.variants.length > 0 && !variant?.isAvailable}
                  pricing={{
                    ...(variant?.isAvailable
                      ? variant
                      : (current.variants
                          .filter((v) => v.isAvailable)
                          .sort(
                            (a, b) =>
                              effectivePrice(a, now, current.discount) -
                              effectivePrice(b, now, current.discount),
                          )[0] ?? current)),
                    discount: current.discount,
                  }}
                />
              ) : (
                <p data-lp-motion="copy" style={textStyles.body}>
                  Currently unavailable
                </p>
              )}
              {current.variants.length > 0 && (
                <fieldset>
                  <legend style={textStyles.label}>Select an option</legend>
                  {current.variants.map((v) => (
                    <button
                      style={textStyles.label}
                      key={v.variantId}
                      type="button"
                      disabled={!current.isAvailable || !v.isAvailable}
                      className="lp-option"
                      aria-pressed={variantId === v.variantId}
                      onClick={() => setVariantId(v.variantId)}
                    >
                      {v.name} — {v.isAvailable ? "Available" : "Unavailable"}
                    </button>
                  ))}
                </fieldset>
              )}
              {enabled ? (
                <>
                  <label style={textStyles.label} className="lp-quantity">
                    Quantity
                    <input
                      style={textStyles.label}
                      type="number"
                      min={1}
                      max={99}
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                    />
                  </label>
                  {context.cartPending && (
                    <p data-lp-motion="copy" style={textStyles.body} role="status">
                      Your order is being submitted. Please wait.
                    </p>
                  )}
                  <button
                    style={textStyles.label}
                    type="button"
                    className="lp-action"
                    disabled={
                      !current.isAvailable ||
                      context.cartPending ||
                      (current.variants.length > 0 && !variant?.isAvailable) ||
                      !Number.isInteger(quantity) ||
                      quantity < 1 ||
                      quantity > 99
                    }
                    onClick={() => {
                      const result = context.onAdd?.(current, variant, quantity, shop);
                      if (!result) return;
                      setNotice(addMessage(current, result));
                      if (result.acceptedQuantity > 0) {
                        closeAction.current = shop ? "cart" : "restore";
                        closeDetail();
                      }
                    }}
                  >
                    {shop ? "Add and review cart" : "Add to cart"}
                  </button>
                </>
              ) : (
                contact && (
                  <a
                    style={textStyles.label}
                    className="lp-action"
                    href={`#${contact.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      closeAction.current = "contact";
                      closeDetail();
                    }}
                  >
                    Contact us
                  </a>
                )
              )}
            </div>
          </div>
        ) : (
          <p data-lp-motion="copy" style={textStyles.body}>
            This product is no longer available.
          </p>
        )}
        <p data-lp-motion="copy" style={textStyles.body} role="status">
          {notice}
        </p>
      </LandingDialogContent>
    </Dialog>
  );
  if (overheadMarket) {
    return (
      <div ref={catalogRoot}>
        <FarmMarketCatalog
          block={block}
          bound={bound}
          now={now}
          enabled={enabled}
          showPurchaseAction={showPurchaseAction}
          cartPending={context.cartPending}
          theme={context.theme}
          templateId={context.templateId}
          inlineOrder={context.inlineOrder}
          highlightKey={context.highlightKey}
          notice={notice}
          textStyles={textStyles}
          isPrimaryMarket={!firstOverheadId || firstOverheadId === block.id}
          registerDialog={context.registerDialog}
          onAdd={add}
          onOpenDetail={open}
        />
        {quickViewDialog}
      </div>
    );
  }
  const cards = cabinet ? [] : shown.slice(0, limit).map(renderCard);
  return (
    <div
      ref={catalogRoot}
      className={`lp-catalog ${appearance?.orderPresentation === "INLINE_SUMMARY" && enabled ? "lp-inline-order" : ""}`}
    >
      <div>
        <div className="lp-section-title">
          <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
            {block.content.heading}
          </BoutiqueHeading>
          <p data-lp-motion="copy" style={textStyles.body}>
            {block.content.body}
          </p>
        </div>
        <label style={textStyles.label} data-lp-motion="action" className="lp-search">
          Search collection
          <input
            style={textStyles.label}
            ref={searchInput}
            data-lp-search
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products"
          />
        </label>
        {(query || activeCategory) && (
          <button
            style={textStyles.label}
            type="button"
            className="lp-clear-filters"
            onClick={() => {
              searchInput.current?.focus({ preventScroll: true });
              setQuery("");
              setCategory("");
              setLimit(24);
            }}
          >
            Clear filters
          </button>
        )}
        {categories.size > 0 && (
          <nav data-lp-motion="action" className="lp-categories" aria-label="Collection categories">
            {[["", "All"] as const, ...categories].map(([value, label]) => (
              <button
                style={textStyles.label}
                type="button"
                key={value}
                aria-pressed={activeCategory === value}
                onClick={() => setCategory(value)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        {shown.length ? (
          cabinet ? (
            <div className="lp-category-cabinets">
              {[...cabinetGroups].map(([key, items]) => (
                <BoutiqueCabinet
                  key={key}
                  category={categories.get(key) ?? "Collection"}
                  items={items}
                  renderCard={renderCard}
                  selected={cabinetSelections.get(key)}
                  onSelect={(itemKey) => {
                    setCabinetSelections((previous) => new Map(previous).set(key, itemKey));
                  }}
                />
              ))}
            </div>
          ) : rail ? (
            <Rail label="products" textStyle={textStyles.label}>
              {cards}
            </Rail>
          ) : (
            <div className={`lp-products lp-columns-${boutique ? 2 : block.content.columns}`}>
              {cards}
            </div>
          )
        ) : (
          <p style={textStyles.body} data-lp-motion="status" className="lp-empty" role="status">
            {bound.length
              ? "No matching items. Try another search or choose All."
              : "No products available right now."}
          </p>
        )}
        {!cabinet && shown.length > limit && (
          <button
            style={textStyles.label}
            type="button"
            className="lp-action"
            onClick={() => setLimit((value) => value + 24)}
          >
            Load more products ({shown.length - limit} remaining)
          </button>
        )}
        <p
          style={textStyles.body}
          data-lp-motion="status"
          className="lp-announcement"
          role="status"
        >
          {notice}
        </p>
      </div>
      {appearance?.orderPresentation === "INLINE_SUMMARY" && enabled && context.inlineOrder && (
        <aside data-lp-motion="copy" className="lp-order-panel">
          {context.inlineOrder}
        </aside>
      )}
      {quickViewDialog}
    </div>
  );
}
export function StorefrontBlock({ block, context }: { block: Block; context: StorefrontContext }) {
  const { mode, boutique } = useLandingMotion();
  const textStyles = landingTextStyles(block);
  if (block.type === "HEADER") return <Header block={block} context={context} />;
  if (block.type === "HERO") return <Hero block={block} context={context} />;
  if (block.type === "CATALOG" || block.type === "MENU")
    return <Catalog block={block} context={context} />;
  if (block.type === "MEDIA_STORY") return <MediaStory block={block} context={context} />;
  if (block.type === "CONTACT") {
    const c = block.content;
    return (
      <div className="lp-contact">
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {c.heading}
        </BoutiqueHeading>
        {c.body && (
          <p data-lp-motion="copy" style={textStyles.body}>
            {c.body}
          </p>
        )}
        <div data-lp-motion={boutique ? "surface" : "copy"} className="lp-contact-details">
          {c.address && (
            <p data-lp-motion="copy" style={textStyles.body}>
              {c.address}
            </p>
          )}
          {c.hours && (
            <p data-lp-motion="copy" style={textStyles.body}>
              {c.hours}
            </p>
          )}
          {c.phone && (
            <a style={textStyles.body} href={`tel:${c.phone.replace(/[^+\d() .-]/g, "")}`}>
              {c.phone}
            </a>
          )}
          {c.email && (
            <a style={textStyles.body} href={`mailto:${encodeURIComponent(c.email)}`}>
              {c.email}
            </a>
          )}
        </div>
        <div data-lp-motion="action" className="lp-actions">
          {[
            [c.facebookUrl, "Facebook"],
            [c.instagramUrl, "Instagram"],
            [c.mapUrl, "Get directions"],
          ].map(([href, label]) =>
            href ? (
              <StorefrontAction
                key={label}
                href={href}
                label={label}
                theme={context.theme}
                textStyle={textStyles.label}
              />
            ) : null,
          )}
        </div>
      </div>
    );
  }
  if (block.type === "TEXT")
    return (
      <div
        className={`lp-text ${block.appearance?.layout === "SPLIT" ? "lp-text-split" : ""}`}
        style={{ textAlign: block.content.alignment === "CENTER" ? "center" : undefined }}
      >
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {block.content.heading}
        </BoutiqueHeading>
        <p data-lp-motion="copy" style={{ whiteSpace: "pre-line", ...textStyles.body }}>
          {block.content.body}
        </p>
      </div>
    );
  if (block.type === "CTA")
    return (
      <div className={`lp-cta ${block.appearance?.layout === "SPLIT" ? "lp-cta-split" : ""}`}>
        {boutique && (
          <BoutiqueCollage
            images={
              (
                context.sections
                  .flatMap((s) => s.components)
                  .find((c) => c.type === "HERO" && c.enabled)?.content as
                  | Extract<Block, { type: "HERO" }>["content"]
                  | undefined
              )?.stripMedia
                ?.slice(0, 4)
                .map((asset) => <AssetImage key={asset.url} media={{ ...asset, alt: "" }} />) ?? []
            }
          />
        )}
        <div>
          <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
            {block.content.heading}
          </BoutiqueHeading>
          <p data-lp-motion="copy" style={textStyles.body}>
            {block.content.body}
          </p>
        </div>
        <div data-lp-motion="action" className="lp-actions">
          <StorefrontAction
            label={block.content.buttonLabel}
            href={block.content.buttonUrl}
            theme={context.theme}
            textStyle={textStyles.label}
          />
        </div>
      </div>
    );
  if (block.type === "FEATURES") {
    const cards = block.content.items.map((i) => (
      <article data-lp-motion="card" key={i.id} data-lp-motion-key={i.id}>
        <span data-lp-motion="icon">
          <Icon icon={i.icon} style={{ width: 50, height: 50 }} />
        </span>
        <span className="lp-boutique-rule" data-lp-motion="rule" aria-hidden="true" />
        <BoutiqueHeading as="h3" data-lp-motion="heading" style={textStyles.heading}>
          {i.title}
        </BoutiqueHeading>
        <p data-lp-motion="copy" style={textStyles.body}>
          {i.body}
        </p>
        {i.action && (
          <StorefrontAction {...i.action} theme={context.theme} textStyle={textStyles.label} />
        )}
      </article>
    ));
    return cards.length ? (
      <div className="lp-features">
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {block.content.heading}
        </BoutiqueHeading>
        {block.appearance?.layout === "RAIL" ? (
          <Rail label="features" textStyle={textStyles.label}>
            {cards}
          </Rail>
        ) : (
          <div className="lp-features-grid">{cards}</div>
        )}
      </div>
    ) : mode === "EDIT" ? (
      <p style={textStyles.body} data-lp-motion="status" className="lp-empty">
        Add features in the inspector.
      </p>
    ) : null;
  }
  if (block.type === "SHOWCASE")
    return block.content.items.length ? (
      <div className="lp-showcase">
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {block.content.heading}
        </BoutiqueHeading>
        <p data-lp-motion="copy" style={textStyles.body}>
          {block.content.body}
        </p>
        <div
          className={`lp-showcase-grid ${block.appearance?.layout === "OFFERING_PATHS" ? "lp-offering-paths" : ""}`}
        >
          {block.content.items.map((i, index) => (
            <article data-lp-motion="card" key={i.id} data-lp-motion-key={i.id}>
              {block.appearance?.showNumbers && (
                <span style={textStyles.label} data-lp-motion="eyebrow" className="lp-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
              )}
              {i.media && <AssetImage media={i.media} />}
              <BoutiqueHeading as="h3" data-lp-motion="heading" style={textStyles.heading}>
                {i.title}
              </BoutiqueHeading>
              <p data-lp-motion="copy" style={textStyles.body}>
                {i.body}
              </p>
              <dl>
                {i.attributes.map((a) => (
                  <div key={`${a.label}:${a.value}`}>
                    <dt style={textStyles.label}>{a.label}</dt>
                    <dd style={textStyles.body}>{a.value}</dd>
                  </div>
                ))}
              </dl>
              <div data-lp-motion="action" className="lp-actions">
                {i.actions.map((a, j) => (
                  <StorefrontAction
                    // biome-ignore lint/suspicious/noArrayIndexKey: These stateless actions have no entry ID and may share a target.
                    key={j}
                    {...a}
                    secondary={j > 0}
                    theme={context.theme}
                    textStyle={textStyles.label}
                  />
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>
    ) : mode === "EDIT" ? (
      <p style={textStyles.body} data-lp-motion="status" className="lp-empty">
        Add your offerings in the inspector.
      </p>
    ) : null;
  if (block.type === "TESTIMONIALS") {
    const entries = block.content.entries.filter(
      (e) =>
        e.enabled &&
        typeof e.quote === "string" &&
        e.quote.trim() &&
        typeof e.author === "string" &&
        e.author.trim(),
    );
    const cards = entries.map((e) => (
      <figure data-lp-motion="card" key={e.id} data-lp-motion-key={e.id} className="lp-testimonial">
        {e.thumbnail && <AssetImage media={e.thumbnail} />}
        <blockquote data-lp-motion="copy" style={textStyles.body}>
          {e.quote}
        </blockquote>
        <figcaption data-lp-motion="copy" style={textStyles.body}>
          {e.author}
          {e.rating && (
            <span style={textStyles.label} role="img" aria-label={`${e.rating} out of 5 stars`}>
              {"★".repeat(Math.floor(e.rating))}
            </span>
          )}
        </figcaption>
      </figure>
    ));
    return entries.length ? (
      <div>
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {block.content.heading}
        </BoutiqueHeading>
        {block.content.displayMode === "RAIL" ? (
          <Rail label="testimonials" textStyle={textStyles.label}>
            {cards}
          </Rail>
        ) : (
          <div className="lp-showcase-grid">{cards}</div>
        )}
      </div>
    ) : mode === "EDIT" ? (
      <p style={textStyles.body} data-lp-motion="status" className="lp-empty">
        Add genuine customer testimonials. Empty testimonials are hidden on your public page.
      </p>
    ) : null;
  }
  if (block.type === "FAQ")
    return block.content.items.length ? (
      <div className="lp-faq">
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {block.content.heading}
        </BoutiqueHeading>
        {block.content.items.map((i) => (
          <details data-lp-motion="card" key={i.id} data-lp-motion-key={i.id}>
            <summary style={textStyles.heading}>{i.question}</summary>
            <p data-lp-motion="copy" style={textStyles.body}>
              {i.answer}
            </p>
          </details>
        ))}
      </div>
    ) : mode === "EDIT" ? (
      <p style={textStyles.body} data-lp-motion="status" className="lp-empty">
        Add questions and answers in the inspector.
      </p>
    ) : null;
  if (block.type === "GALLERY") {
    const media = block.content.media?.length
      ? block.content.media
      : block.content.mediaUrls.map((u) => mediaFromUrl(u, block.content.heading));
    const pictures = media.map((a, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: Gallery media can repeat and has no entry ID; images are stateless.
      <AssetImage key={i} media={a} />
    ));
    return media.length ? (
      <div className="lp-gallery">
        <BoutiqueHeading as="h2" data-lp-motion="heading" style={textStyles.heading}>
          {block.content.heading}
        </BoutiqueHeading>
        {block.appearance?.layout === "RAIL" ? (
          <Rail label="gallery images" textStyle={textStyles.label}>
            {pictures}
          </Rail>
        ) : (
          <div
            className={`lp-gallery-grid lp-columns-${block.content.columns} ${block.appearance?.layout === "COLLAGE" ? "lp-gallery-collage" : ""}`}
          >
            {pictures}
          </div>
        )}
      </div>
    ) : mode === "EDIT" ? (
      <p style={textStyles.body} data-lp-motion="status" className="lp-empty">
        Add gallery images in the inspector.
      </p>
    ) : null;
  }
  if (block.type === "FOOTER")
    return (
      <footer className="lp-footer">
        <p style={textStyles.body} data-lp-motion="copy" className="lp-footer-statement">
          {block.content.statement}
        </p>
        <p style={textStyles.heading} data-lp-motion="heading" className="lp-footer-brand">
          {block.content.brand}
        </p>
        <nav data-lp-motion="action" aria-label="Footer navigation">
          {block.content.links.map((a) => (
            <a
              style={textStyles.label}
              key={`${actionHref(a.target)}:${a.label}`}
              href={actionHref(a.target)}
            >
              {a.label}
            </a>
          ))}
        </nav>
        {block.content.legal && <small style={textStyles.body}>{block.content.legal}</small>}
      </footer>
    );
  return <LegacyBlock component={block} theme={context.theme} menuItems={[]} inSection />;
}
