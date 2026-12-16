import type {
  FarmDepartmentBinding,
  FarmProductCrop,
  FarmRotisserieConfig,
  FarmVessel,
  LandingCatalogItem,
  LandingPageComponent,
} from "@/types/landing-page";

export const FARM_VESSEL_ORDER: readonly FarmVessel[] = ["CUTTING_BOARD", "CHAFING_DISH", "BASKET"];

export const FARM_VESSEL_META: Record<
  FarmVessel,
  {
    label: string;
    description: string;
    className: string;
    frameUrl: string;
    /** Opening aspect ratio W/H used by Fit photo containment math. */
    openingAspect: number;
    isCircle: boolean;
    surfaceTone: string;
  }
> = {
  CUTTING_BOARD: {
    label: "Wooden board",
    description: "Acacia cutting board · #F7E3D6 counter · red gingham",
    className: "",
    frameUrl: "/landing-assets/web/farm-and-market/frame-board.webp",
    openingAspect: (1.5 * 0.667) / 0.691,
    isCircle: false,
    surfaceTone: "#F7E3D6",
  },
  CHAFING_DISH: {
    label: "Silver tray",
    description: "Open silver buffet tray · #FFF0CD counter · red gingham + sheen",
    className: "lp-farm-tray",
    frameUrl: "/landing-assets/web/farm-and-market/frame-tray.webp",
    openingAspect: (1.5 * 0.729) / 0.697,
    isCircle: false,
    surfaceTone: "#FFF0CD",
  },
  BASKET: {
    label: "Woven basket",
    description: "Braided bilao basket · #E6EFCE counter · green gingham",
    className: "lp-farm-bilao",
    frameUrl: "/landing-assets/web/farm-and-market/frame-bilao.webp",
    openingAspect: 1,
    isCircle: true,
    surfaceTone: "#E6EFCE",
  },
};

export const FARM_DEFAULT_ASSETS = {
  valley: "/landing-assets/web/farm-and-market/valley.webp",
  valleyPhone: "/landing-assets/web/farm-and-market/valley-phone.webp",
  hearth: "/landing-assets/web/farm-and-market/hearth.webp",
  lechonPoster: "/landing-assets/web/farm-and-market/lechon-poster.webp",
  lechonTurn: "/landing-assets/web/farm-and-market/lechon-turn.webp",
} as const;

/**
 * Resolve the category design preset for any dynamic category (not limited to 3).
 * Uses the merchant's explicit binding when configured, otherwise cycles deterministically.
 */
export function resolveDepartmentVessel(
  categoryId: string,
  index: number,
  bindings?: FarmDepartmentBinding[],
): FarmVessel {
  const direct = bindings?.find((entry) => entry.categoryId === categoryId);
  if (direct) return direct.vessel;
  return FARM_VESSEL_ORDER[index % FARM_VESSEL_ORDER.length] ?? "CUTTING_BOARD";
}

// Identify a replacement without persisting another copy of the merchant's URL.
export function farmPhotoSourceKey(url: string | undefined) {
  if (!url) return undefined;
  let value = 2166136261;
  for (let i = 0; i < url.length; i++) value = Math.imul(value ^ url.charCodeAt(i), 16777619);
  return `${url.length}-${(value >>> 0).toString(16)}`;
}

export function resolveProductCrop(
  productKey: string,
  crops?: FarmProductCrop[],
  imageUrl?: string,
): { fit: boolean; x: number; y: number; zoom: number } {
  const entry = crops?.find((crop) => crop.productKey === productKey);
  if (!entry || (entry.sourceKey && entry.sourceKey !== farmPhotoSourceKey(imageUrl)))
    return { fit: false, x: 50, y: 50, zoom: 100 };
  return {
    fit: Boolean(entry.fit),
    x: Math.max(0, Math.min(100, entry.x)),
    y: Math.max(0, Math.min(100, entry.y)),
    zoom: Math.max(100, Math.min(240, entry.zoom)),
  };
}

/**
 * Exact Fit-photo containment percentages inside the frame opening:
 * - Rectangular openings (board/tray): 0.92 * min(W/w, H/h)
 * - Circular opening (bilao): 0.97 * W / sqrt(w^2 + h^2) so all four corners stay inside the braid.
 */
export function computeFitDimensions(
  vessel: FarmVessel,
  naturalRatio: number,
): { widthPercent: number; heightPercent: number } {
  const meta = FARM_VESSEL_META[vessel];
  const safeRatio = Number.isFinite(naturalRatio) && naturalRatio > 0 ? naturalRatio : 1;
  const a = safeRatio / meta.openingAspect;
  const heightFraction = meta.isCircle ? 0.97 / Math.hypot(a, 1) : 0.92 / Math.max(a, 1);
  return {
    widthPercent: 100 * heightFraction * a,
    heightPercent: 100 * heightFraction,
  };
}

export function farmCategoryAnchorId(blockId: string, categoryKey: string) {
  const slug = Array.from(categoryKey, (char) =>
    /[a-zA-Z0-9-]/.test(char) ? char : "_" + char.codePointAt(0)?.toString(16) + "_",
  ).join("");
  return `farm-cat-${blockId}-${slug}`;
}

export function farmKitchenAnchorId(blockId: string) {
  return `farm-kitchen-${blockId}`;
}

export function farmDirectoryAnchorId(blockId: string) {
  return `farm-featured-${blockId}`;
}

export function farmOrderAnchorId(blockId: string) {
  return `farm-order-${blockId}`;
}

export function isFarmRotisserieEnabled(rotisserie?: FarmRotisserieConfig): boolean {
  return Boolean(rotisserie) && rotisserie?.enabled !== false;
}

export type MarketBlock = Extract<LandingPageComponent, { type: "CATALOG" | "MENU" }>;

export function boundMarketItems(block: MarketBlock, items: LandingCatalogItem[]) {
  const binding = block.content.categoryBinding;
  const keys = new Set(
    block.type === "CATALOG"
      ? block.content.catalogItemRefs.map((r) => `${r.sourceType}:${r.sourceId}`)
      : block.content.menuItemIds.map((id) => `MENU_ITEM:${id}`),
  );
  return items.filter(
    (item) =>
      (block.type !== "MENU" || item.sourceType === "MENU_ITEM") &&
      item.effectiveActive !== false &&
      (binding
        ? binding.mode === "ALL_CATEGORIES" || binding.categoryIds.includes(item.categoryId ?? "")
        : !keys.size || keys.has(item.key)),
  );
}

export function farmCategoryGroupKey(item: LandingCatalogItem) {
  return item.categoryId
    ? `id:${item.categoryId}`
    : item.category
      ? `name:${item.category}`
      : "uncategorized";
}

// A missing explicit target must never redirect shoppers to a different department.
export function kitchenTarget(block: MarketBlock, items: LandingCatalogItem[]) {
  const config = block.appearance?.farmRotisserie;
  if (!isFarmRotisserieEnabled(config)) return undefined;
  const id = config?.categoryId?.trim();
  const grouped = new Map(items.map((item) => [farmCategoryGroupKey(item), item.categoryId ?? ""]));
  return [...grouped].find(([, key], index) =>
    id
      ? key === id
      : resolveDepartmentVessel(key, index, block.appearance?.farmDepartments) === "CHAFING_DISH",
  )?.[0];
}

export const FARM_SEARCH_EVENT = "lp-farm-open-search";
