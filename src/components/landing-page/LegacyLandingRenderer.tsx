import { Icon } from "@iconify/react";
import { useEffect, useRef, useState } from "react";
import { CatalogDiscountPrice } from "@/components/CatalogDiscountPrice";
import { StoredImage } from "@/components/StoredImage";
import { effectivePrice, useCatalogPricingClock } from "@/lib/catalog-discounts";
import { getMenuMediaEmbed, getMenuMediaUrls } from "@/lib/google-drive";
import { landingTextStyles } from "@/lib/landing-page/typography";
import type {
  LandingCatalogItem,
  LandingMenuItem,
  LandingPageComponent,
  LandingPageDisplayMode,
  LandingPageSection,
  LandingPageTheme,
} from "@/types/landing-page";
import { MotionBlock, MotionSection } from "./motion/LandingMotion";

type LandingPageRendererProps = {
  theme: LandingPageTheme;
  sections: LandingPageSection[];
  menuItems: LandingMenuItem[];
  catalogItems?: LandingCatalogItem[];
  onAddToCart?: (item: LandingCatalogItem) => void;
  compact?: boolean;
};

function radius(theme: LandingPageTheme) {
  if (theme.buttonStyle === "PILL") return "999px";
  if (theme.buttonStyle === "SQUARE") return "0.25rem";
  return "0.85rem";
}

export function contrastingButtonText(background: string) {
  const channels = background
    .replace("#", "")
    .match(/.{2}/g)
    ?.map((value) => {
      const channel = Number.parseInt(value, 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
  if (channels?.length !== 3) return "#ffffff";
  const luminance =
    (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

function ActionLink({
  href,
  children,
  secondary = false,
  textColor,
  textStyle,
  theme,
}: {
  href: string;
  children: React.ReactNode;
  secondary?: boolean;
  textColor?: string;
  textStyle?: React.CSSProperties;
  theme: LandingPageTheme;
}) {
  if (!href || !children) return null;
  return (
    <a
      data-lp-motion="action"
      href={href}
      className="inline-flex items-center justify-center px-5 py-3 text-sm font-bold transition hover:-translate-y-0.5"
      style={{
        ...textStyle,
        borderRadius: radius(theme),
        background: secondary ? "transparent" : theme.primaryColor,
        color:
          textColor || (secondary ? theme.textColor : contrastingButtonText(theme.primaryColor)),
        border: `1px solid ${secondary ? theme.textColor : theme.primaryColor}`,
      }}
    >
      {children}
    </a>
  );
}

function Media({ url, title, className = "" }: { url: string; title: string; className?: string }) {
  if (!url) return null;
  const embed = getMenuMediaEmbed(url);
  if (embed && embed.provider !== "Uploaded image")
    return (
      <iframe
        src={embed.embedUrl}
        title={title}
        className={`h-full min-h-52 w-full border-0 ${className}`}
        loading="lazy"
        allow="autoplay; fullscreen"
        allowFullScreen
      />
    );
  return (
    <StoredImage
      data-lp-motion="media"
      placeholder="skeleton"
      src={url}
      alt={title}
      className={`h-full w-full object-cover ${className}`}
      loading="lazy"
    />
  );
}

export function sectionScrollStyle(section: LandingPageSection): React.CSSProperties {
  return section.maxHeight && section.maxHeight > 0
    ? { maxHeight: section.maxHeight, overflowY: "auto", overflowX: "hidden" }
    : {};
}

function CatalogItemsLayout({
  children,
  heading,
  columns,
  displayMode = "VERTICAL",
  previewDevice,
  count,
  textStyle,
}: {
  children: React.ReactNode;
  heading: string;
  columns: 2 | 3 | 4;
  displayMode?: LandingPageDisplayMode;
  previewDevice?: "DESKTOP" | "TABLET" | "MOBILE";
  count: number;
  textStyle?: React.CSSProperties;
}) {
  const track = useRef<HTMLElement>(null);
  const horizontal = displayMode === "HORIZONTAL";
  const previewColumns = Math.min(
    previewDevice === "MOBILE" ? 1 : previewDevice === "TABLET" ? 2 : columns,
    count,
  );
  const gridClass =
    columns === 4
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      : columns === 3
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        : "grid-cols-1 sm:grid-cols-2";
  const carouselClass =
    columns === 4
      ? "lg:auto-cols-[calc((100%_-_3.75rem)/4)]"
      : columns === 3
        ? "lg:auto-cols-[calc((100%_-_2.5rem)/3)]"
        : "lg:auto-cols-[calc((100%_-_1.25rem)/2)]";
  function scroll(direction: number) {
    const element = track.current;
    if (!element) return;
    element.scrollBy({
      left: direction * element.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <div className="mt-7 min-w-0">
      {horizontal && count > 1 && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs opacity-65" style={textStyle}>
            Swipe or use the arrows to browse.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              aria-label={`Previous ${heading} items`}
              className="rounded-full border p-2 hover:opacity-70"
              onClick={() => scroll(-1)}
            >
              <Icon icon="solar:alt-arrow-left-linear" />
            </button>
            <button
              type="button"
              aria-label={`Next ${heading} items`}
              className="rounded-full border p-2 hover:opacity-70"
              onClick={() => scroll(1)}
            >
              <Icon icon="solar:alt-arrow-right-linear" />
            </button>
          </div>
        </div>
      )}
      <section
        ref={track}
        aria-label={horizontal ? `${heading} carousel` : `${heading} items`}
        tabIndex={horizontal ? 0 : undefined}
        className={`grid min-w-0 gap-5 ${horizontal ? `grid-flow-col auto-cols-[85%] snap-x snap-mandatory overflow-x-auto pb-3 ${previewDevice ? "" : `sm:auto-cols-[calc((100%_-_1.25rem)/2)] ${carouselClass}`}` : previewDevice ? "" : gridClass}`}
        style={
          previewDevice
            ? horizontal
              ? {
                  gridAutoColumns:
                    previewDevice === "MOBILE" && count > 1
                      ? "85%"
                      : `calc((100% - ${(previewColumns - 1) * 1.25}rem) / ${previewColumns})`,
                }
              : { gridTemplateColumns: `repeat(${previewColumns}, minmax(0, 1fr))` }
            : undefined
        }
      >
        {children}
      </section>
    </div>
  );
}

function MenuSection({
  component,
  menuItems,
  theme,
  previewDevice,
  inSection,
  onAddToCart,
}: {
  component: Extract<LandingPageComponent, { type: "MENU" }>;
  menuItems: LandingMenuItem[];
  theme: LandingPageTheme;
  previewDevice?: "DESKTOP" | "TABLET" | "MOBILE";
  inSection?: boolean;
  onAddToCart?: (item: LandingCatalogItem) => void;
}) {
  const items: LandingCatalogItem[] = menuItems
    .filter((item) => item.showOnLandingPage !== false)
    .map((item) => ({
      key: `MENU_ITEM:${item._id}`,
      sourceType: "MENU_ITEM",
      sourceId: item._id,
      name: item.name,
      description: "",
      category: item.category || "Food",
      categoryId: item.categoryId,
      productType: "FOOD",
      mediaUrls: getMenuMediaUrls(item),
      price: item.sellingPricePerServing ?? "0",
      variants: [],
      isFeatured: false,
      isAvailable: item.isAvailable === true,
    }));
  return (
    <CatalogSection
      component={component}
      catalogItems={items}
      theme={theme}
      previewDevice={previewDevice}
      inSection={inSection}
      onAddToCart={onAddToCart}
    />
  );
}

function CatalogSection({
  component,
  catalogItems,
  theme,
  previewDevice,
  inSection,
  onAddToCart,
}: {
  component: Extract<LandingPageComponent, { type: "CATALOG" | "MENU" }>;
  catalogItems: LandingCatalogItem[];
  theme: LandingPageTheme;
  previewDevice?: "DESKTOP" | "TABLET" | "MOBILE";
  inSection?: boolean;
  onAddToCart?: (item: LandingCatalogItem) => void;
}) {
  const textStyles = landingTextStyles(component);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const searchTerm = search.trim().toLocaleLowerCase();
  const searchLabel = component.type === "MENU" ? "Search menu items" : "Search products";
  const groups = new Map<string, { name: string; items: LandingCatalogItem[] }>();
  for (const item of catalogItems) {
    const binding = component.content.categoryBinding;
    if (
      item.effectiveActive === false ||
      (binding?.mode === "SELECTED_CATEGORIES" &&
        !binding.categoryIds.includes(item.categoryId ?? ""))
    )
      continue;
    const name = item.category?.trim() || item.productType.replaceAll("_", " ");
    const key = name.toLocaleLowerCase();
    const group = groups.get(key) ?? { name, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  const activeCategory = selectedCategory && groups.has(selectedCategory) ? selectedCategory : null;
  useEffect(() => {
    if (selectedCategory && !activeCategory) setSelectedCategory(null);
  }, [selectedCategory, activeCategory]);
  const visibleGroups = [...groups]
    .filter(([key]) => !activeCategory || key === activeCategory)
    .map(
      ([key, group]) =>
        [
          key,
          {
            ...group,
            items: group.items.filter((item) =>
              [
                item.name,
                item.description,
                group.name,
                ...item.variants.flatMap((variant) => [
                  variant.name,
                  ...variant.attributes.flatMap((attribute) => [attribute.name, attribute.value]),
                ]),
              ]
                .join(" ")
                .toLocaleLowerCase()
                .includes(searchTerm),
            ),
          },
        ] as const,
    )
    .filter(([, group]) => group.items.length > 0);
  const now = useCatalogPricingClock(catalogItems.map((item) => item.discount));
  return (
    <section
      id={component.type === "MENU" ? "menu" : "products"}
      className={inSection ? "" : "px-6 py-12 sm:px-10"}
    >
      <div className="mx-auto max-w-6xl">
        <h2 data-lp-motion="heading" style={textStyles.heading} className="text-3xl font-bold">
          {component.content.heading}
        </h2>
        {component.content.body && (
          <p data-lp-motion="copy" style={textStyles.body} className="mt-3 max-w-2xl opacity-70">
            {component.content.body}
          </p>
        )}
        <div className="mt-6 flex min-w-0 items-end gap-2">
          <label className="block min-w-0 flex-1">
            <span className="mb-2 block text-sm font-semibold" style={textStyles.label}>
              {searchLabel}
            </span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                component.type === "MENU"
                  ? "Search dishes or categories…"
                  : "Search products or categories…"
              }
              className="w-full min-w-0 rounded-xl border px-4 py-3 text-sm outline-offset-2"
              style={{
                background: theme.surfaceColor,
                color: theme.textColor,
                ...textStyles.label,
              }}
            />
          </label>
          {search && (
            <button
              style={textStyles.label}
              type="button"
              onClick={() => setSearch("")}
              className="shrink-0 rounded-xl border px-3 py-3 text-sm font-semibold"
            >
              Clear search
            </button>
          )}
          {(search || activeCategory) && (
            <button
              style={textStyles.label}
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedCategory(null);
              }}
              className="shrink-0 rounded-xl border px-3 py-3 text-sm font-semibold"
            >
              Clear filters
            </button>
          )}
        </div>
        {catalogItems.length ? (
          <>
            <nav
              aria-label={component.type === "MENU" ? "Menu categories" : "Product categories"}
              className="mt-6 flex gap-2 overflow-x-auto pb-3"
            >
              {[
                { key: null, name: "All" },
                ...[...groups].map(([key, group]) => ({ key, name: group.name })),
              ].map((category) => (
                <button
                  key={category.key ?? "all-categories"}
                  type="button"
                  aria-pressed={activeCategory === category.key}
                  className="shrink-0 rounded-full border px-5 py-2 text-sm font-semibold"
                  style={
                    activeCategory === category.key
                      ? {
                          background: theme.primaryColor,
                          color:
                            component.buttonTextColor || contrastingButtonText(theme.primaryColor),
                          borderColor: theme.primaryColor,
                          ...textStyles.label,
                        }
                      : { color: "inherit", ...textStyles.label }
                  }
                  onClick={() => setSelectedCategory(category.key)}
                >
                  {category.name}
                </button>
              ))}
            </nav>
            {!visibleGroups.length && (
              <p
                style={textStyles.body}
                role="status"
                className="mt-6 rounded-xl border border-dashed p-6 text-center text-sm"
              >
                No matching items{activeCategory ? " in this category" : ""}. Try another search
                {activeCategory ? " or choose All" : ""}.
              </p>
            )}
            {visibleGroups.map(([key, group]) => (
              <section key={key} aria-label={group.name} className="mt-6 min-w-0">
                <h3
                  data-lp-motion="heading"
                  style={textStyles.heading}
                  className="text-xl font-bold"
                >
                  {group.name}
                </h3>
                <CatalogItemsLayout
                  heading={group.name}
                  columns={component.content.columns}
                  displayMode="HORIZONTAL"
                  previewDevice={previewDevice}
                  count={group.items.length}
                  textStyle={textStyles.body}
                >
                  {group.items.map((item) => {
                    const availableVariants = item.variants.filter(
                      (variant) => variant.isAvailable,
                    );
                    const available =
                      item.isAvailable && (!item.variants.length || availableVariants.length > 0);
                    const lowest = [...availableVariants].sort(
                      (left, right) =>
                        effectivePrice(left, now, item.discount) -
                        effectivePrice(right, now, item.discount),
                    )[0];
                    return (
                      <article
                        data-lp-motion="card"
                        key={item.key}
                        className="min-w-0 snap-start overflow-hidden border shadow-sm"
                        style={{
                          background: theme.surfaceColor,
                          borderColor: `${theme.primaryColor}25`,
                          borderRadius: "1.25rem",
                        }}
                      >
                        {item.mediaUrls[0] && (
                          <div className="h-44 overflow-hidden">
                            <Media url={item.mediaUrls[0]} title={item.name} />
                          </div>
                        )}
                        <div className="p-5">
                          <p
                            className="text-xs font-bold uppercase tracking-widest"
                            style={{ color: theme.primaryColor, ...textStyles.label }}
                          >
                            {item.category || item.productType.replaceAll("_", " ")}
                          </p>
                          <h3
                            data-lp-motion="heading"
                            style={textStyles.heading}
                            className="mt-1 text-lg font-bold"
                          >
                            {item.name}
                          </h3>
                          {item.description && (
                            <p
                              style={textStyles.body}
                              className="mt-2 line-clamp-2 text-sm opacity-65"
                            >
                              {item.description}
                            </p>
                          )}
                          <div className="mt-3" style={{ color: theme.primaryColor }}>
                            {available ? (
                              <CatalogDiscountPrice
                                typography={textStyles}
                                liveCountdown
                                now={now}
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
                            ) : (
                              <span style={textStyles.body}>Currently unavailable</span>
                            )}
                          </div>
                          {onAddToCart && (
                            <button
                              type="button"
                              className="mt-4 w-full px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                              style={{
                                background: theme.primaryColor,
                                color:
                                  component.buttonTextColor ||
                                  contrastingButtonText(theme.primaryColor),
                                borderRadius: radius(theme),
                                ...textStyles.label,
                              }}
                              disabled={!available}
                              onClick={() => onAddToCart(item)}
                            >
                              {available
                                ? item.variants.length
                                  ? "Choose options"
                                  : "Add to cart"
                                : "Unavailable"}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </CatalogItemsLayout>
              </section>
            ))}
          </>
        ) : (
          <div
            style={textStyles.body}
            className="mt-6 rounded-2xl border border-dashed p-8 text-center text-sm opacity-60"
          >
            {component.type === "MENU"
              ? "No menu items are available yet."
              : "No catalog items are available yet."}
          </div>
        )}
      </div>
    </section>
  );
}

export function LandingPageComponentView({
  component,
  menuItems,
  catalogItems = [],
  onAddToCart,
  theme,
  previewDevice,
  inSection = false,
}: {
  component: LandingPageComponent;
  menuItems: LandingMenuItem[];
  catalogItems?: LandingCatalogItem[];
  onAddToCart?: (item: LandingCatalogItem) => void;
  theme: LandingPageTheme;
  previewDevice?: "DESKTOP" | "TABLET" | "MOBILE";
  inSection?: boolean;
}) {
  const textStyles = landingTextStyles(component);
  if (component.type === "HERO")
    return (
      <section
        className={`grid min-h-[420px] items-center gap-8 ${inSection ? "" : "px-6 py-14 sm:px-10"} ${previewDevice === "MOBILE" ? "grid-cols-1" : previewDevice ? "grid-cols-2" : "lg:grid-cols-2"}`}
      >
        <div className="mx-auto w-full max-w-xl lg:ml-auto lg:mr-0">
          {component.content.eyebrow && (
            <p
              className="text-xs font-bold uppercase tracking-[.25em]"
              style={{ color: theme.primaryColor, ...textStyles.label }}
            >
              {component.content.eyebrow}
            </p>
          )}
          <h1
            data-lp-motion="heading"
            style={textStyles.heading}
            className="mt-4 text-4xl font-bold leading-tight sm:text-5xl"
          >
            {component.content.title}
          </h1>
          {component.content.body && (
            <p
              data-lp-motion="copy"
              style={textStyles.body}
              className="mt-5 text-lg leading-relaxed opacity-70"
            >
              {component.content.body}
            </p>
          )}
          <div className="mt-7 flex flex-wrap gap-3">
            <ActionLink
              textStyle={textStyles.label}
              textColor={component.buttonTextColor}
              href={component.content.primaryUrl}
              theme={theme}
            >
              {component.content.primaryLabel}
            </ActionLink>
            <ActionLink
              textStyle={textStyles.label}
              textColor={component.buttonTextColor}
              href={component.content.secondaryUrl}
              theme={theme}
              secondary
            >
              {component.content.secondaryLabel}
            </ActionLink>
          </div>
        </div>
        {component.content.mediaUrl ? (
          <div className="min-h-72 overflow-hidden shadow-xl" style={{ borderRadius: "2rem" }}>
            <Media url={component.content.mediaUrl} title={component.content.title} />
          </div>
        ) : (
          <div
            className="grid min-h-72 place-items-center rounded-[2rem] border border-dashed"
            style={{
              borderColor: `${theme.primaryColor}55`,
              background: `${theme.primaryColor}10`,
            }}
          >
            <Icon
              icon="solar:gallery-linear"
              className="size-24"
              style={{ color: `${theme.primaryColor}80` }}
            />
          </div>
        )}
      </section>
    );
  if (component.type === "TEXT")
    return (
      <section
        className={`${inSection ? "" : "px-6 py-12 sm:px-10"} ${component.content.alignment === "CENTER" ? "text-center" : ""}`}
      >
        <div className="mx-auto max-w-4xl">
          <h2 data-lp-motion="heading" style={textStyles.heading} className="text-3xl font-bold">
            {component.content.heading}
          </h2>
          <p
            data-lp-motion="copy"
            style={textStyles.body}
            className="mt-4 whitespace-pre-line leading-7 opacity-75"
          >
            {component.content.body}
          </p>
        </div>
      </section>
    );
  if (component.type === "MENU")
    return (
      <MenuSection
        component={component}
        menuItems={menuItems}
        theme={theme}
        previewDevice={previewDevice}
        inSection={inSection}
        onAddToCart={onAddToCart}
      />
    );
  if (component.type === "CATALOG")
    return (
      <CatalogSection
        component={component}
        catalogItems={catalogItems}
        theme={theme}
        previewDevice={previewDevice}
        inSection={inSection}
        onAddToCart={onAddToCart}
      />
    );
  if (component.type === "GALLERY")
    return (
      <section className={inSection ? "" : "px-6 py-12 sm:px-10"}>
        <div className="mx-auto max-w-6xl">
          <h2 data-lp-motion="heading" style={textStyles.heading} className="text-3xl font-bold">
            {component.content.heading}
          </h2>
          {component.content.mediaUrls.length ? (
            <div
              className={`mt-7 grid gap-4 ${previewDevice ? "" : component.content.columns === 4 ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" : component.content.columns === 3 ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" : "grid-cols-1 sm:grid-cols-2"}`}
              style={
                previewDevice
                  ? {
                      gridTemplateColumns: `repeat(${previewDevice === "MOBILE" ? 1 : previewDevice === "TABLET" ? 2 : component.content.columns}, minmax(0, 1fr))`,
                    }
                  : undefined
              }
            >
              {component.content.mediaUrls.map((url, index) => (
                <div key={url} className="h-56 overflow-hidden rounded-2xl">
                  <Media url={url} title={`${component.content.heading} ${index + 1}`} />
                </div>
              ))}
            </div>
          ) : (
            <div
              style={textStyles.body}
              className="mt-6 rounded-2xl border border-dashed p-8 text-center text-sm opacity-60"
            >
              Add public media links to build the gallery.
            </div>
          )}
        </div>
      </section>
    );
  if (component.type === "CONTACT")
    return (
      <section
        id={inSection ? undefined : "contact"}
        className={inSection ? "" : "px-6 py-12 sm:px-10"}
      >
        <div
          className="mx-auto grid max-w-5xl gap-8 rounded-3xl p-8 sm:grid-cols-2"
          style={{ background: theme.surfaceColor }}
        >
          <div>
            <p
              className="text-xs font-bold uppercase tracking-widest"
              style={{ color: theme.primaryColor, ...textStyles.label }}
            >
              Get in touch
            </p>
            <h2
              data-lp-motion="heading"
              style={textStyles.heading}
              className="mt-2 text-3xl font-bold"
            >
              {component.content.heading}
            </h2>
            <p data-lp-motion="copy" style={textStyles.body} className="mt-4 opacity-70">
              {component.content.body}
            </p>
          </div>
          <div className="space-y-3 text-sm">
            {component.content.address && (
              <p data-lp-motion="copy" style={textStyles.body}>
                <strong style={textStyles.body}>Address:</strong> {component.content.address}
              </p>
            )}
            {component.content.phone && (
              <p data-lp-motion="copy" style={textStyles.body}>
                <strong style={textStyles.body}>Phone:</strong>{" "}
                <a style={textStyles.body} href={`tel:${component.content.phone}`}>
                  {component.content.phone}
                </a>
              </p>
            )}
            {component.content.email && (
              <p data-lp-motion="copy" style={textStyles.body}>
                <strong style={textStyles.body}>Email:</strong>{" "}
                <a style={textStyles.body} href={`mailto:${component.content.email}`}>
                  {component.content.email}
                </a>
              </p>
            )}
            {component.content.hours && (
              <p data-lp-motion="copy" style={textStyles.body} className="whitespace-pre-line">
                <strong style={textStyles.body}>Hours:</strong> {component.content.hours}
              </p>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              {component.content.facebookUrl && (
                <a
                  href={component.content.facebookUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold"
                  style={{ color: theme.primaryColor, ...textStyles.label }}
                >
                  Facebook
                </a>
              )}
              {component.content.instagramUrl && (
                <a
                  href={component.content.instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold"
                  style={{ color: theme.primaryColor, ...textStyles.label }}
                >
                  Instagram
                </a>
              )}
              {component.content.mapUrl && (
                <a
                  href={component.content.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold"
                  style={{ color: theme.primaryColor, ...textStyles.label }}
                >
                  Open map
                </a>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  if (component.type !== "CTA") return null;
  return (
    <section className={`${inSection ? "" : "px-6 py-12 sm:px-10"} text-center`}>
      <div
        className="mx-auto max-w-4xl rounded-3xl px-8 py-12 text-white"
        style={{ background: theme.primaryColor }}
      >
        <h2 data-lp-motion="heading" style={textStyles.heading} className="text-3xl font-bold">
          {component.content.heading}
        </h2>
        <p
          data-lp-motion="copy"
          style={textStyles.body}
          className="mx-auto mt-3 max-w-2xl opacity-85"
        >
          {component.content.body}
        </p>
        <div className="mt-6">
          <ActionLink
            textStyle={textStyles.label}
            textColor={component.buttonTextColor}
            href={component.content.buttonUrl}
            theme={{ ...theme, primaryColor: theme.surfaceColor, textColor: "white" }}
          >
            {component.content.buttonLabel}
          </ActionLink>
        </div>
      </div>
    </section>
  );
}

export function LandingPageRenderer({
  theme,
  sections,
  menuItems,
  catalogItems = [],
  onAddToCart,
  compact = false,
}: LandingPageRendererProps) {
  const enabledSections = sections.filter((section) => section.enabled);
  const enabledCount = enabledSections.reduce(
    (count, section) => count + section.components.filter((component) => component.enabled).length,
    0,
  );
  return (
    <div
      className={`min-h-full overflow-hidden ${theme.fontStyle === "CLASSIC" ? "font-display" : "font-sans"} ${theme.motionLevel === "OFF" ? "lp-motion-off" : ""}`}
      style={{
        background: theme.backgroundColor,
        color: theme.textColor,
        fontSize: compact ? "0.82rem" : undefined,
      }}
    >
      {enabledSections.map((section) => {
        const components = section.components.filter((component) => component.enabled);
        const widthClass =
          section.contentWidth === "FULL"
            ? "max-w-none"
            : section.contentWidth === "CONTAINED"
              ? "mx-auto max-w-5xl"
              : "mx-auto max-w-7xl";
        const paddingClass =
          section.padding === "NONE"
            ? ""
            : section.padding === "SMALL"
              ? "px-4 py-5 sm:px-6"
              : section.padding === "LARGE"
                ? "px-6 py-16 sm:px-10"
                : "px-5 py-10 sm:px-8";
        const gapClass =
          section.gap === "NONE"
            ? "gap-0"
            : section.gap === "SMALL"
              ? "gap-3"
              : section.gap === "LARGE"
                ? "gap-10"
                : "gap-6";
        return (
          <section
            key={section.id}
            id={section.id}
            data-lp-motion-section=""
            aria-label={section.name}
            tabIndex={section.maxHeight ? 0 : undefined}
            style={{
              ...sectionScrollStyle(section),
              background: section.backgroundColor || "transparent",
              color: section.textColor || "inherit",
            }}
          >
            <MotionSection settings={section.motion}>
              {section.anchor && section.anchor !== section.id && <span id={section.anchor} />}
              <div className={`${widthClass} ${paddingClass}`}>
                <MotionBlock cue identity={`section:${section.id}`} />
                <div className={`grid grid-cols-12 ${gapClass}`}>
                  {components.map((component) => (
                    <div
                      key={component.id}
                      data-block-id={component.id}
                      data-lp-block-type={component.type}
                      className={`min-w-0 ${
                        component.width === "FULL"
                          ? "col-span-12"
                          : component.width === "TWO_THIRDS"
                            ? "col-span-12 md:col-span-8"
                            : component.width === "HALF"
                              ? "col-span-12 md:col-span-6"
                              : "col-span-12 md:col-span-4"
                      }`}
                    >
                      <MotionBlock
                        settings={component.motion}
                        owner={component.type}
                        identity={component.id}
                      >
                        <LandingPageComponentView
                          component={component}
                          menuItems={menuItems}
                          catalogItems={catalogItems}
                          onAddToCart={onAddToCart}
                          theme={theme}
                          inSection
                        />
                      </MotionBlock>
                    </div>
                  ))}
                </div>
              </div>
            </MotionSection>
          </section>
        );
      })}
      {!enabledCount && (
        <div className="grid min-h-96 place-items-center p-8 text-center opacity-60">
          Add a component to start building your page.
        </div>
      )}
    </div>
  );
}
