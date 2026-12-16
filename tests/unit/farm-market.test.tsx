import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FarmMarketCatalog } from "@/components/landing-page/blocks/FarmMarketCatalog";
import { FarmRotisserie } from "@/components/landing-page/blocks/FarmRotisserie";
import {
  boundMarketItems,
  computeFitDimensions,
  farmPhotoSourceKey,
  kitchenTarget,
  resolveDepartmentVessel,
  resolveProductCrop,
} from "@/components/landing-page/blocks/farm-market-frames";
import {
  FarmCategoryDesignsInspector,
  FarmMarketStyleInspector,
} from "@/components/landing-page/editor/FarmMarketInspector";
import { LandingMotionProvider } from "@/components/landing-page/motion/LandingMotion";
import type {
  LandingCatalogItem,
  LandingPageComponent,
  LandingPageTheme,
} from "@/types/landing-page";

vi.mock("@/api/client", () => ({
  api: vi.fn().mockResolvedValue({ items: [] }),
}));

const theme: LandingPageTheme = {
  primaryColor: "#103F30",
  backgroundColor: "#FFF8E6",
  surfaceColor: "#FFFCF0",
  textColor: "#103F30",
  accentColor: "#B83217",
  mutedTextColor: "#445D50",
  borderColor: "#E5D8BC",
  fontStyle: "MODERN",
  buttonStyle: "PILL",
  contentMaxWidth: 1440,
  bodyFont: "APP_SANS",
  motionLevel: "OFF",
  motionStyle: "FARM_MARKET",
};

function makeItem(
  overrides: Partial<LandingCatalogItem> & { key: string; name: string },
): LandingCatalogItem {
  return {
    sourceType: "PRODUCT",
    sourceId: overrides.key.split(":")[1] ?? overrides.key,
    description: `${overrides.name} fresh from the farm.`,
    category: "Fresh pork",
    categoryId: "cat-1",
    productType: "FARM_PRODUCT",
    mediaUrls: ["https://example.test/item.webp"],
    price: 380,
    variants: [],
    isFeatured: false,
    isAvailable: true,
    effectiveActive: true,
    ...overrides,
  };
}

function makeBlock(
  type: "CATALOG" | "MENU",
  appearance?: LandingPageComponent["appearance"],
): Extract<LandingPageComponent, { type: "CATALOG" | "MENU" }> {
  if (type === "MENU") {
    return {
      id: "menu-block-1",
      type: "MENU",
      enabled: true,
      width: "FULL",
      content: {
        heading: "Daily menu",
        body: "",
        menuItemIds: [],
        columns: 3,
        displayMode: "HORIZONTAL",
        categoryBinding: { mode: "ALL_CATEGORIES" },
      },
      appearance: {
        cardLayout: "OVERHEAD_MARKET",
        showDirectory: true,
        ...appearance,
      },
    };
  }
  return {
    id: "catalog-block-1",
    type: "CATALOG",
    enabled: true,
    width: "FULL",
    content: {
      heading: "Featured products",
      body: "",
      catalogItemRefs: [],
      columns: 3,
      displayMode: "HORIZONTAL",
      categoryBinding: { mode: "ALL_CATEGORIES" },
    },
    appearance: {
      cardLayout: "OVERHEAD_MARKET",
      showDirectory: true,
      ...appearance,
    },
  };
}

describe("Farm & Market frame and vessel helpers", () => {
  it("shows a kitchen only for a bound target and filters inactive and non-menu entries", () => {
    const meal = makeItem({
      key: "MENU_ITEM:1",
      name: "Roast",
      sourceType: "MENU_ITEM",
      categoryId: "meals",
    });
    const other = makeItem({ key: "PRODUCT:2", name: "Carrots", categoryId: "produce" });
    const menu = makeBlock("MENU", { farmRotisserie: { enabled: true, categoryId: "meals" } });
    const bound = boundMarketItems(menu, [
      other,
      meal,
      { ...meal, key: "MENU_ITEM:3", effectiveActive: false },
    ]);
    expect(bound).toEqual([meal]);
    expect(kitchenTarget(menu, bound)).toBe("id:meals");
    expect(kitchenTarget(menu, [other])).toBeUndefined();
    const all = makeBlock("CATALOG", { farmRotisserie: { enabled: true } });
    expect(kitchenTarget(all, [other])).toBeUndefined();
    expect(kitchenTarget(all, [other, meal])).toBe("id:meals");
  });

  it("resolves explicit category design bindings and cycles deterministically for unassigned categories", () => {
    const bindings = [
      { categoryId: "cat-a", vessel: "BASKET" as const },
      { categoryId: "cat-b", vessel: "BASKET" as const },
      { categoryId: "cat-c", vessel: "CHAFING_DISH" as const },
    ];
    expect(resolveDepartmentVessel("cat-a", 0, bindings)).toBe("BASKET");
    expect(resolveDepartmentVessel("cat-b", 1, bindings)).toBe("BASKET");
    expect(resolveDepartmentVessel("cat-c", 2, bindings)).toBe("CHAFING_DISH");
    // Dynamic 4th, 5th, 6th categories cycle cleanly
    expect(resolveDepartmentVessel("cat-d", 3, bindings)).toBe("CUTTING_BOARD");
    expect(resolveDepartmentVessel("cat-e", 4, bindings)).toBe("CHAFING_DISH");
    expect(resolveDepartmentVessel("cat-f", 5, bindings)).toBe("BASKET");
  });

  it("computes rectangular and circular Fit-photo containment dimensions", () => {
    const circle = computeFitDimensions("BASKET", 1);
    expect(circle.widthPercent).toBeCloseTo(68.589, 1);
    expect(circle.heightPercent).toBeCloseTo(68.589, 1);
    expect(Math.hypot(circle.widthPercent, circle.heightPercent)).toBeLessThanOrEqual(98);

    const wideBoard = computeFitDimensions("CUTTING_BOARD", 2);
    expect(wideBoard.widthPercent).toBeLessThanOrEqual(92.1);
    expect(wideBoard.heightPercent).toBeLessThanOrEqual(92.1);
  });

  it("clamps product crop parameters safely", () => {
    expect(
      resolveProductCrop("PRODUCT:1", [{ productKey: "PRODUCT:1", x: -10, y: 150, zoom: 999 }]),
    ).toEqual({ fit: false, x: 0, y: 100, zoom: 240 });
    expect(resolveProductCrop("PRODUCT:missing", [])).toEqual({
      fit: false,
      x: 50,
      y: 50,
      zoom: 100,
    });
  });
});

describe("FarmMarketCatalog dynamic categories, carousel & search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("supports 5 dynamic categories sharing the 3 designs, keyboard navigation, and inline receipt", () => {
    const items: LandingCatalogItem[] = [
      makeItem({
        key: "PRODUCT:1",
        name: "Liempo Cut",
        categoryId: "c1",
        category: "Pork",
        price: 390,
      }),
      makeItem({
        key: "PRODUCT:2",
        name: "Kasim Cut",
        categoryId: "c1",
        category: "Pork",
        price: 360,
      }),
      makeItem({
        key: "PRODUCT:3",
        name: "Pata Cut",
        categoryId: "c1",
        category: "Pork",
        price: 320,
      }),
      makeItem({
        key: "PRODUCT:4",
        name: "Whole Lechon",
        categoryId: "c2",
        category: "Roasts",
        price: 5400,
      }),
      makeItem({
        key: "PRODUCT:5",
        name: "Lechon Belly",
        categoryId: "c2",
        category: "Roasts",
        price: 1150,
      }),
      makeItem({
        key: "PRODUCT:6",
        name: "Pechay Bundle",
        categoryId: "c3",
        category: "Greens",
        price: 85,
      }),
      makeItem({
        key: "PRODUCT:7",
        name: "Farm Eggs",
        categoryId: "c4",
        category: "Dairy & Eggs",
        price: 240,
      }),
      makeItem({
        key: "PRODUCT:8",
        name: "Atchara Jar",
        categoryId: "c5",
        category: "Pantry",
        price: 180,
      }),
    ];

    const onAdd = vi.fn();
    const onOpenDetail = vi.fn();
    const block = makeBlock("CATALOG", {
      orderPresentation: "INLINE_SUMMARY",
      farmDepartments: [
        { categoryId: "c1", vessel: "CUTTING_BOARD" },
        { categoryId: "c2", vessel: "CHAFING_DISH" },
        { categoryId: "c3", vessel: "BASKET" },
        { categoryId: "c4", vessel: "BASKET" },
        { categoryId: "c5", vessel: "CUTTING_BOARD" },
      ],
      farmRotisserie: { enabled: true, categoryId: "c2" },
    });

    const { container } = render(
      <LandingMotionProvider mode="PUBLIC" level="OFF" style="FARM_MARKET">
        <FarmMarketCatalog
          block={block}
          bound={items}
          now={Date.now()}
          enabled
          showPurchaseAction
          theme={theme}
          templateId="farm-and-market"
          inlineOrder={<div data-testid="receipt-body">Live checkout form</div>}
          notice=""
          textStyles={{}}
          isPrimaryMarket
          onAdd={onAdd}
          onOpenDetail={onOpenDetail}
        />
      </LandingMotionProvider>,
    );

    // All 5 dynamic categories rendered in directory and counter rows
    const stalls = container.querySelector(".lp-farm-stalls");
    expect(stalls?.getAttribute("data-count")).toBe("5");
    const counters = [...container.querySelectorAll<HTMLElement>(".lp-farm-counter")];
    expect(counters).toHaveLength(5);
    expect(counters.map((node) => node.dataset.vessel)).toEqual([
      "CUTTING_BOARD",
      "CHAFING_DISH",
      "BASKET",
      "BASKET",
      "CUTTING_BOARD",
    ]);

    // 2-item category renders 2 unique slots (no duplicated products)
    const roastCounter = counters[1]!;
    expect(roastCounter.querySelectorAll(".lp-farm-vessel")).toHaveLength(2);

    // 1-item category renders single centered item without Prev/Next controls
    const greensCounter = counters[2]!;
    expect(greensCounter.querySelectorAll(".lp-farm-vessel")).toHaveLength(1);
    expect(within(greensCounter).queryByRole("button", { name: /Next product/i })).toBeNull();

    // 3-item category supports keyboard navigation and immediate CTA update
    const porkCounter = counters[0]!;
    expect(
      within(porkCounter).getByRole("heading", { level: 3, name: "Liempo Cut" }),
    ).toBeVisible();
    const rail = porkCounter.querySelector(".lp-farm-rail")!;
    fireEvent.keyDown(rail, { key: "ArrowRight" });
    expect(within(porkCounter).getByRole("heading", { level: 3, name: "Kasim Cut" })).toBeVisible();
    fireEvent.keyDown(rail, { key: "End" });
    expect(within(porkCounter).getByRole("heading", { level: 3, name: "Pata Cut" })).toBeVisible();
    fireEvent.keyDown(rail, { key: "Home" });
    expect(
      within(porkCounter).getByRole("heading", { level: 3, name: "Liempo Cut" }),
    ).toBeVisible();

    // Stationary Add button triggers onAdd for active item
    fireEvent.click(within(porkCounter).getByRole("button", { name: /Add to basket/i }));
    expect(onAdd).toHaveBeenCalledWith(items[0], expect.any(HTMLElement), false);

    // Inline receipt renders inside serrated paper order section
    expect(screen.getByTestId("receipt-body")).toBeVisible();
  });

  it("renders MENU blocks with per-category designs and supports CATALOG/INQUIRY View details", () => {
    const menuItems: LandingCatalogItem[] = [
      makeItem({
        key: "MENU_ITEM:10",
        sourceType: "MENU_ITEM",
        name: "Sinigang na Baboy",
        categoryId: "m1",
        category: "Soups",
        price: 340,
      }),
      makeItem({
        key: "MENU_ITEM:11",
        sourceType: "MENU_ITEM",
        name: "Ensaladang Talong",
        categoryId: "m2",
        category: "Sides",
        price: 150,
      }),
    ];
    const onOpenDetail = vi.fn();
    const block = makeBlock("MENU", {
      farmDepartments: [
        { categoryId: "m1", vessel: "CHAFING_DISH" },
        { categoryId: "m2", vessel: "BASKET" },
      ],
    });

    const { container } = render(
      <LandingMotionProvider mode="PUBLIC" level="OFF" style="FARM_MARKET">
        <FarmMarketCatalog
          block={block}
          bound={menuItems}
          now={Date.now()}
          enabled={false}
          showPurchaseAction={false}
          theme={theme}
          templateId="farm-and-market"
          notice=""
          textStyles={{}}
          isPrimaryMarket
          onAdd={vi.fn()}
          onOpenDetail={onOpenDetail}
        />
      </LandingMotionProvider>,
    );

    const counters = [...container.querySelectorAll<HTMLElement>(".lp-farm-counter")];
    expect(counters.map((node) => node.dataset.vessel)).toEqual(["CHAFING_DISH", "BASKET"]);
    const detailButtons = screen.getAllByRole("button", { name: "View details" });
    expect(detailButtons).toHaveLength(2);
    fireEvent.click(detailButtons[0]!);
    expect(onOpenDetail).toHaveBeenCalledWith(menuItems[0], expect.any(HTMLElement));
  });
});

describe("FarmRotisserie accessibility and fallback contract", () => {
  it("hides Pause control under reduced motion and keeps action link visible", () => {
    render(
      <LandingMotionProvider mode="PUBLIC" level="OFF" style="FARM_MARKET">
        <FarmRotisserie id="kitchen-1" targetHref="#cooked" targetLabel="See cooked food" />
      </LandingMotionProvider>,
    );

    expect(screen.getByRole("link", { name: "See cooked food" })).toHaveAttribute(
      "href",
      "#cooked",
    );
    expect(screen.queryByRole("button", { name: /Pause|Resume/i })).toBeNull();
    expect(screen.getByText("1 · LECHON MANOK")).toBeInTheDocument();
    expect(screen.getByText("2 · WHOLE LECHON")).toBeInTheDocument();
    expect(screen.getByText("3 · LECHON BELLY")).toBeInTheDocument();
  });
});

describe("FarmCategoryDesignsInspector builder controls", () => {
  it("previews the actual frame and resets the crop when a new photo replaces it", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const item = makeItem({ key: "PRODUCT:42", name: "Kangkong", categoryId: "c" });
    const block = makeBlock("CATALOG", {
      farmDepartments: [{ categoryId: "c", vessel: "BASKET" }],
    });
    const onChange = vi.fn();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <FarmMarketStyleInspector block={block} catalog={[item]} onChange={onChange} />
      </QueryClientProvider>,
    );
    expect(container.querySelector(".lp-farm-crop-preview .lp-farm-bilao img")).toHaveAttribute(
      "src",
      item.mediaUrls[0],
    );
    fireEvent.change(screen.getByLabelText("Product photo framing mode"), {
      target: { value: "FIT" },
    });
    const crops = onChange.mock.calls[0]?.[0].appearance.farmProductCrops;
    expect(crops[0].sourceKey).toBe(farmPhotoSourceKey(item.mediaUrls[0]));
    expect(resolveProductCrop(item.key, crops, item.mediaUrls[0]).fit).toBe(true);
    expect(resolveProductCrop(item.key, crops, "/new-photo.webp")).toEqual({
      fit: false,
      x: 50,
      y: 50,
      zoom: 100,
    });
  });

  it("lets merchants assign any of the 3 designs per dynamic category on CATALOG and MENU blocks", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const catalog: LandingCatalogItem[] = [
      makeItem({
        key: "MENU_ITEM:1",
        sourceType: "MENU_ITEM",
        name: "Soup",
        categoryId: "mc1",
        category: "Soups",
      }),
      makeItem({
        key: "MENU_ITEM:2",
        sourceType: "MENU_ITEM",
        name: "Salad",
        categoryId: "mc2",
        category: "Salads",
      }),
      makeItem({
        key: "MENU_ITEM:3",
        sourceType: "MENU_ITEM",
        name: "Grill",
        categoryId: "mc3",
        category: "Grills",
      }),
      makeItem({
        key: "MENU_ITEM:4",
        sourceType: "MENU_ITEM",
        name: "Dessert",
        categoryId: "mc4",
        category: "Desserts",
      }),
    ];
    const onChange = vi.fn();
    const block = makeBlock("MENU");

    render(
      <QueryClientProvider client={queryClient}>
        <FarmCategoryDesignsInspector block={block} catalog={catalog} onChange={onChange} />
      </QueryClientProvider>,
    );

    const dessertSelect = screen.getByLabelText("Desserts counter design");
    fireEvent.change(dessertSelect, { target: { value: "CHAFING_DISH" } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        appearance: expect.objectContaining({
          farmDepartments: [{ categoryId: "mc4", vessel: "CHAFING_DISH" }],
        }),
      }),
    );
  });
});
