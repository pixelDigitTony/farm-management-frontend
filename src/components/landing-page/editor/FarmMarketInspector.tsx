import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/api/client";
import type {
  FarmDepartmentBinding,
  FarmMapPin,
  FarmProductCrop,
  FarmRotisserieConfig,
  FarmVessel,
  HeroComponent,
  LandingCatalogItem,
  LandingPageComponent,
  LandingPageSection,
} from "@/types/landing-page";
import { FarmProductFrame } from "../blocks/FarmProductFrame";
import {
  boundMarketItems,
  FARM_DEFAULT_ASSETS,
  FARM_VESSEL_META,
  FARM_VESSEL_ORDER,
  farmCategoryGroupKey,
  farmPhotoSourceKey,
  isFarmRotisserieEnabled,
  resolveDepartmentVessel,
  resolveProductCrop,
} from "../blocks/farm-market-frames";
import type { CatalogCategory } from "./CategoryBindingEditor";

type MarketBlock = Extract<LandingPageComponent, { type: "CATALOG" | "MENU" }>;

type CategoryOption = {
  id: string;
  name: string;
  sourceType: "PRODUCT" | "MENU_ITEM";
  activeCount: number;
};

const PIN_ICONS: Array<{ value: NonNullable<FarmMapPin["icon"]>; label: string }> = [
  { value: "pig", label: "Pig / Farm" },
  { value: "fire", label: "Fire / Kitchen" },
  { value: "sprout", label: "Sprout / Produce" },
  { value: "leaf", label: "Leaf" },
  { value: "pin", label: "Map pin" },
  { value: "star", label: "Star" },
];

function useDynamicCategories(catalog: LandingCatalogItem[], menuOnly: boolean): CategoryOption[] {
  const query = useQuery({
    queryKey: ["landing-categories"],
    queryFn: () => api<{ items: CatalogCategory[] }>("/landing-page/categories"),
    refetchOnWindowFocus: true,
  });

  return useMemo(() => {
    const map = new Map<string, CategoryOption>();
    for (const cat of query.data?.items ?? []) {
      if (menuOnly && cat.sourceType !== "MENU_ITEM") continue;
      map.set(cat._id, {
        id: cat._id,
        name: cat.name,
        sourceType: cat.sourceType,
        activeCount: cat.activeNow,
      });
    }
    for (const item of catalog) {
      if (menuOnly && item.sourceType !== "MENU_ITEM") continue;
      if (!item.categoryId) continue;
      const existing = map.get(item.categoryId);
      if (existing) {
        if (!query.data?.items?.length && item.effectiveActive !== false) {
          existing.activeCount += 1;
        }
      } else {
        map.set(item.categoryId, {
          id: item.categoryId,
          name: item.category || "Category",
          sourceType: item.sourceType,
          activeCount: item.effectiveActive !== false ? 1 : 0,
        });
      }
    }
    return [...map.values()];
  }, [catalog, menuOnly, query.data?.items]);
}

function filterBlockCategories(
  allCategories: CategoryOption[],
  block: MarketBlock,
): CategoryOption[] {
  const binding = block.content.categoryBinding;
  if (binding?.mode === "SELECTED_CATEGORIES") {
    const byId = new Map(allCategories.map((cat) => [cat.id, cat]));
    return binding.categoryIds.map(
      (id) =>
        byId.get(id) ?? {
          id,
          name: "Selected category",
          sourceType: block.type === "MENU" ? "MENU_ITEM" : "PRODUCT",
          activeCount: 0,
        },
    );
  }
  return allCategories;
}

export function FarmCategoryDesignsInspector({
  block,
  catalog,
  onChange,
}: {
  block: MarketBlock;
  catalog: LandingCatalogItem[];
  onChange: (block: LandingPageComponent) => void;
}) {
  const [filter, setFilter] = useState("");
  const allCategories = useDynamicCategories(catalog, block.type === "MENU");
  const categories = useMemo(
    () => filterBlockCategories(allCategories, block),
    [allCategories, block],
  );
  const marketItems = useMemo(() => boundMarketItems(block, catalog), [block, catalog]);
  const groupKeys = [...new Set(marketItems.map(farmCategoryGroupKey))];
  const bindings = block.appearance?.farmDepartments ?? [];
  const bindingMap = useMemo(
    () => new Map(bindings.map((entry) => [entry.categoryId, entry])),
    [bindings],
  );

  const visibleCategories = useMemo(() => {
    const term = filter.trim().toLowerCase();
    if (!term) return categories;
    return categories.filter((cat) => cat.name.toLowerCase().includes(term));
  }, [categories, filter]);

  const [capacityError, setCapacityError] = useState("");
  const updateBindings = (next: FarmDepartmentBinding[]) => {
    if (next.length > 200) {
      setCapacityError(
        "Up to 200 categories can have a custom design. Switch another category to Auto to free a slot.",
      );
      return;
    }
    setCapacityError("");
    onChange({
      ...block,
      appearance: {
        ...block.appearance,
        farmDepartments: next.length ? next : undefined,
      },
    });
  };

  const setCategoryVessel = (categoryId: string, vesselValue: string) => {
    const existing = bindingMap.get(categoryId);
    if (!vesselValue) {
      updateBindings(bindings.filter((entry) => entry.categoryId !== categoryId));
      return;
    }
    const nextEntry: FarmDepartmentBinding = {
      categoryId,
      vessel: vesselValue as FarmVessel,
      ...(existing?.featuredKey ? { featuredKey: existing.featuredKey } : {}),
    };
    const exists = bindings.some((entry) => entry.categoryId === categoryId);
    updateBindings(
      exists
        ? bindings.map((entry) => (entry.categoryId === categoryId ? nextEntry : entry))
        : [...bindings, nextEntry],
    );
  };

  const setCategoryFeatured = (categoryId: string, autoVessel: FarmVessel, featuredKey: string) => {
    const existing = bindingMap.get(categoryId);
    if (!featuredKey && !existing) return;
    if (!featuredKey && existing) {
      updateBindings(
        bindings.map((entry) =>
          entry.categoryId === categoryId
            ? { categoryId: entry.categoryId, vessel: entry.vessel }
            : entry,
        ),
      );
      return;
    }
    const nextEntry: FarmDepartmentBinding = {
      categoryId,
      vessel: existing?.vessel ?? autoVessel,
      featuredKey,
    };
    const exists = bindings.some((entry) => entry.categoryId === categoryId);
    updateBindings(
      exists
        ? bindings.map((entry) => (entry.categoryId === categoryId ? nextEntry : entry))
        : [...bindings, nextEntry],
    );
  };

  return (
    <fieldset className="lb-inspector-group">
      <legend>Category counter designs</legend>
      <p className="lb-help">
        Assign any of the 3 counter designs to each dynamic category (Wooden board, Silver tray, or
        Woven basket). Categories left on Auto cycle through the 3 styles automatically.
      </p>

      {capacityError && <p role="alert">{capacityError}</p>}
      {categories.length > 6 && (
        <label className="lb-field">
          <span>Filter categories</span>
          <input
            type="search"
            value={filter}
            placeholder="Find a category…"
            onChange={(event) => setFilter(event.target.value)}
          />
        </label>
      )}

      {visibleCategories.length === 0 ? (
        <p className="lb-help">
          {categories.length === 0
            ? "No categories bound yet. Add products or select categories above to customize each category's counter design."
            : "No matching categories."}
        </p>
      ) : (
        <div className="max-h-80 space-y-2 overflow-auto pr-1">
          {visibleCategories.map((cat) => {
            const position = groupKeys.indexOf(`id:${cat.id}`);
            const index = position < 0 ? categories.indexOf(cat) : position;
            const explicit = bindingMap.get(cat.id);
            const autoVessel =
              FARM_VESSEL_ORDER[index % FARM_VESSEL_ORDER.length] ?? "CUTTING_BOARD";
            const resolvedVessel = explicit?.vessel ?? autoVessel;
            const meta = FARM_VESSEL_META[resolvedVessel];
            const catItems = marketItems.filter(
              (item) =>
                item.categoryId === cat.id &&
                item.effectiveActive !== false &&
                (block.type !== "MENU" || item.sourceType === "MENU_ITEM"),
            );

            return (
              <div key={cat.id} className="lb-array-item space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <strong className="flex items-center gap-2 text-xs font-semibold">
                    <span
                      aria-hidden="true"
                      style={{
                        display: "inline-block",
                        width: 12,
                        height: 12,
                        borderRadius: 999,
                        background: meta.surfaceTone,
                        border: "1px solid #103f3044",
                        flex: "none",
                      }}
                    />
                    {cat.name}
                  </strong>
                  <small className="text-xs text-stone-500">{cat.activeCount} active</small>
                </div>

                <label className="lb-field">
                  <span>Counter design</span>
                  <select
                    aria-label={`${cat.name} counter design`}
                    value={explicit?.vessel ?? ""}
                    onChange={(event) => setCategoryVessel(cat.id, event.target.value)}
                  >
                    <option value="">Auto ({FARM_VESSEL_META[autoVessel].label})</option>
                    {FARM_VESSEL_ORDER.map((vessel) => (
                      <option key={vessel} value={vessel}>
                        {FARM_VESSEL_META[vessel].label}
                      </option>
                    ))}
                  </select>
                </label>

                {catItems.length > 1 && (
                  <label className="lb-field">
                    <span>Featured item</span>
                    <select
                      aria-label={`${cat.name} featured item`}
                      value={explicit?.featuredKey ?? ""}
                      onChange={(event) =>
                        setCategoryFeatured(cat.id, autoVessel, event.target.value)
                      }
                    >
                      <option value="">Auto (first available)</option>
                      {catItems.map((item) => (
                        <option key={item.key} value={item.key}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

export function FarmMarketStyleInspector({
  block,
  catalog,
  onChange,
}: {
  block: MarketBlock;
  catalog: LandingCatalogItem[];
  onChange: (block: LandingPageComponent) => void;
}) {
  const allCategories = useDynamicCategories(catalog, block.type === "MENU");
  const categories = useMemo(
    () => filterBlockCategories(allCategories, block),
    [allCategories, block],
  );
  const eligibleItems = useMemo(() => boundMarketItems(block, catalog), [block, catalog]);

  const [selectedProductKey, setSelectedProductKey] = useState("");
  const product = eligibleItems.find((item) => item.key === selectedProductKey) ?? eligibleItems[0];
  const activeProductKey = product?.key ?? "";
  const photo = product?.mediaUrls[0];
  const groupKeys = [...new Set(eligibleItems.map(farmCategoryGroupKey))];
  const vessel =
    product &&
    resolveDepartmentVessel(
      product.categoryId ?? "",
      groupKeys.indexOf(farmCategoryGroupKey(product)),
      block.appearance?.farmDepartments,
    );
  const crops = block.appearance?.farmProductCrops ?? [];
  const activeCrop = resolveProductCrop(activeProductKey, crops, photo);
  const hasExplicitCrop = crops.some((entry) => entry.productKey === activeProductKey);

  const updateCrop = (patch: Partial<FarmProductCrop>) => {
    if (!activeProductKey) return;
    const nextEntry: FarmProductCrop = {
      productKey: activeProductKey,
      sourceKey: farmPhotoSourceKey(photo),
      fit: patch.fit ?? activeCrop.fit,
      x: patch.x ?? activeCrop.x,
      y: patch.y ?? activeCrop.y,
      zoom: patch.zoom ?? activeCrop.zoom,
    };
    const nextCrops = hasExplicitCrop
      ? crops.map((entry) => (entry.productKey === activeProductKey ? nextEntry : entry))
      : [...crops, nextEntry];
    onChange({
      ...block,
      appearance: {
        ...block.appearance,
        farmProductCrops: nextCrops,
      },
    });
  };

  const resetCrop = () => {
    if (!activeProductKey) return;
    const nextCrops = crops.filter((entry) => entry.productKey !== activeProductKey);
    onChange({
      ...block,
      appearance: {
        ...block.appearance,
        farmProductCrops: nextCrops.length ? nextCrops : undefined,
      },
    });
  };

  const rotisserie = block.appearance?.farmRotisserie;
  const rotisserieEnabled = isFarmRotisserieEnabled(rotisserie);

  const updateRotisserie = (patch: Partial<FarmRotisserieConfig>) => {
    const next: FarmRotisserieConfig = {
      enabled: true,
      heading: "Lechon",
      headingAccent: "on the spit.",
      hint: "Drag the rotisserie or tap for a quarter turn.",
      posterUrl: FARM_DEFAULT_ASSETS.lechonPoster,
      turnSheetUrl: FARM_DEFAULT_ASSETS.lechonTurn,
      hearthUrl: FARM_DEFAULT_ASSETS.hearth,
      ...rotisserie,
      ...patch,
    };
    onChange({
      ...block,
      appearance: {
        ...block.appearance,
        farmRotisserie: next,
      },
    });
  };

  return (
    <>
      <label className="lb-checkbox">
        <input
          type="checkbox"
          checked={block.appearance?.showDirectory !== false}
          onChange={(event) =>
            onChange({
              ...block,
              appearance: {
                ...block.appearance,
                showDirectory: event.target.checked,
              },
            })
          }
        />
        Show Featured products directory
      </label>

      <FarmCategoryDesignsInspector block={block} catalog={catalog} onChange={onChange} />

      <fieldset className="lb-inspector-group">
        <legend>Product photo framing</legend>
        {eligibleItems.length === 0 ? (
          <p className="lb-help">Add active items to adjust photo crop and framing.</p>
        ) : (
          <>
            <label className="lb-field">
              <span>Product</span>
              <select
                aria-label="Product photo to frame"
                value={activeProductKey}
                onChange={(event) => setSelectedProductKey(event.target.value)}
              >
                {eligibleItems.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name}
                    {item.category ? ` (${item.category})` : ""}
                  </option>
                ))}
              </select>
            </label>

            {product && vessel && (
              <div
                style={{
                  background: FARM_VESSEL_META[vessel].surfaceTone,
                  borderRadius: 12,
                  padding: 10,
                }}
              >
                <FarmProductFrame
                  vessel={vessel}
                  imageUrl={photo}
                  productKey={product.key}
                  productName={product.name}
                  crops={crops}
                  className="lp-farm-crop-preview"
                />
              </div>
            )}
            {!hasExplicitCrop && crops.length >= 300 && (
              <p role="status">Reset another photo to free one of the 300 custom crops.</p>
            )}
            <fieldset disabled={!hasExplicitCrop && crops.length >= 300}>
              <label className="lb-field">
                <span>Framing mode</span>
                <select
                  aria-label="Product photo framing mode"
                  value={activeCrop.fit ? "FIT" : "FILL"}
                  onChange={(event) => updateCrop({ fit: event.target.value === "FIT" })}
                >
                  <option value="FILL">Fill frame (crop &amp; zoom)</option>
                  <option value="FIT">Fit photo (keep whole subject inside frame)</option>
                </select>
              </label>

              {!activeCrop.fit && (
                <>
                  <label className="lb-field">
                    <span>Horizontal focal point ({activeCrop.x}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={activeCrop.x}
                      onChange={(event) => updateCrop({ x: Number(event.target.value) })}
                    />
                  </label>
                  <label className="lb-field">
                    <span>Vertical focal point ({activeCrop.y}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={activeCrop.y}
                      onChange={(event) => updateCrop({ y: Number(event.target.value) })}
                    />
                  </label>
                  <label className="lb-field">
                    <span>Zoom ({activeCrop.zoom}%)</span>
                    <input
                      type="range"
                      min={100}
                      max={240}
                      step={5}
                      value={activeCrop.zoom}
                      onChange={(event) => updateCrop({ zoom: Number(event.target.value) })}
                    />
                  </label>
                </>
              )}
            </fieldset>
            {hasExplicitCrop && (
              <button type="button" className="lb-text-button" onClick={resetCrop}>
                Reset photo framing
              </button>
            )}
          </>
        )}
      </fieldset>

      <fieldset className="lb-inspector-group">
        <legend>Rotisserie kitchen feature</legend>
        <label className="lb-checkbox">
          <input
            type="checkbox"
            checked={rotisserieEnabled}
            onChange={(event) => updateRotisserie({ enabled: event.target.checked })}
          />
          Show 3-roast rotisserie section
        </label>

        {rotisserieEnabled && (
          <>
            <label className="lb-field">
              <span>Place before category</span>
              <select
                aria-label="Rotisserie target category"
                value={rotisserie?.categoryId ?? ""}
                onChange={(event) =>
                  updateRotisserie({ categoryId: event.target.value || undefined })
                }
              >
                <option value="">Auto (first Silver tray category)</option>
                {rotisserie?.categoryId &&
                  !categories.some((c) => c.id === rotisserie.categoryId) && (
                    <option value={rotisserie.categoryId}>Missing category · kitchen hidden</option>
                  )}
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="lb-field">
              <span>Heading</span>
              <input
                maxLength={80}
                value={rotisserie?.heading ?? "Lechon"}
                onChange={(event) => updateRotisserie({ heading: event.target.value })}
              />
            </label>
            <label className="lb-field">
              <span>Accent line</span>
              <input
                maxLength={80}
                value={rotisserie?.headingAccent ?? "on the spit."}
                onChange={(event) => updateRotisserie({ headingAccent: event.target.value })}
              />
            </label>
            <label className="lb-field">
              <span>Gesture hint</span>
              <input
                maxLength={160}
                value={rotisserie?.hint ?? "Drag the rotisserie or tap for a quarter turn."}
                onChange={(event) => updateRotisserie({ hint: event.target.value })}
              />
            </label>
            <label className="lb-field">
              <span>Action button label</span>
              <input
                maxLength={40}
                value={rotisserie?.actionLabel ?? ""}
                placeholder="See cooked food"
                onChange={(event) =>
                  updateRotisserie({ actionLabel: event.target.value || undefined })
                }
              />
            </label>
            <label className="lb-field">
              <span>Poster image URL</span>
              <input
                maxLength={1000}
                value={rotisserie?.posterUrl ?? ""}
                placeholder={FARM_DEFAULT_ASSETS.lechonPoster}
                onChange={(event) =>
                  updateRotisserie({ posterUrl: event.target.value || undefined })
                }
              />
            </label>
            <label className="lb-field">
              <span>Turn sheet URL (3600 × 2520, six columns of ten frames)</span>
              <input
                maxLength={1000}
                value={rotisserie?.turnSheetUrl ?? ""}
                placeholder={FARM_DEFAULT_ASSETS.lechonTurn}
                onChange={(event) =>
                  updateRotisserie({ turnSheetUrl: event.target.value || undefined })
                }
              />
            </label>
            <label className="lb-field">
              <span>Hearth backdrop URL</span>
              <input
                maxLength={1000}
                value={rotisserie?.hearthUrl ?? ""}
                placeholder={FARM_DEFAULT_ASSETS.hearth}
                onChange={(event) =>
                  updateRotisserie({ hearthUrl: event.target.value || undefined })
                }
              />
            </label>
          </>
        )}
      </fieldset>
    </>
  );
}

export function FarmHeroPinsInspector({
  block,
  sections,
  catalog,
  onChange,
}: {
  block: HeroComponent;
  sections: LandingPageSection[];
  catalog: LandingCatalogItem[];
  onChange: (block: LandingPageComponent) => void;
}) {
  const categories = useDynamicCategories(catalog, false);
  const pins = block.content.mapPins ?? [];

  const updatePins = (next: FarmMapPin[]) => {
    onChange({
      ...block,
      content: {
        ...block.content,
        mapPins: next.length ? next.slice(0, 8) : undefined,
      },
    });
  };

  const addPin = () => {
    const firstCat = categories[0];
    const nextPin: FarmMapPin = {
      id: crypto.randomUUID(),
      label: firstCat ? firstCat.name.slice(0, 40) : "Farm market",
      icon: "pin",
      x: 50,
      y: 62,
      mobileX: 50,
      mobileY: 66,
      target: firstCat ? { kind: "CATEGORY", categoryId: firstCat.id } : { kind: "KITCHEN" },
    };
    updatePins([...pins, nextPin]);
  };

  return (
    <fieldset className="lb-inspector-group">
      <legend>Valley map pins ({pins.length}/8)</legend>
      <p className="lb-help">
        Place clickable pins on the valley illustration to jump directly to a category, the
        rotisserie kitchen, or another section. Pins targeting empty categories hide automatically.
      </p>
      {pins.map((pin, index) => (
        <div key={pin.id} className="lb-array-item space-y-2">
          <div className="lb-array-controls">
            <span>{index + 1}</span>
            <button
              type="button"
              aria-label={`Move map pin ${index + 1} up`}
              disabled={index === 0}
              onClick={() => {
                const copy = [...pins];
                const prev = copy[index - 1];
                const current = copy[index];
                if (!prev || !current) return;
                copy[index - 1] = current;
                copy[index] = prev;
                updatePins(copy);
              }}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move map pin ${index + 1} down`}
              disabled={index === pins.length - 1}
              onClick={() => {
                const copy = [...pins];
                const next = copy[index + 1];
                const current = copy[index];
                if (!next || !current) return;
                copy[index + 1] = current;
                copy[index] = next;
                updatePins(copy);
              }}
            >
              ↓
            </button>
            <button
              type="button"
              aria-label={`Remove map pin ${index + 1}`}
              onClick={() => updatePins(pins.filter((_, i) => i !== index))}
            >
              ×
            </button>
          </div>

          <label className="lb-field">
            <span>Pin label</span>
            <input
              maxLength={40}
              value={pin.label}
              onChange={(event) =>
                updatePins(
                  pins.map((entry, i) =>
                    i === index ? { ...entry, label: event.target.value } : entry,
                  ),
                )
              }
            />
          </label>

          <label className="lb-field">
            <span>Icon</span>
            <select
              value={pin.icon ?? "pin"}
              onChange={(event) =>
                updatePins(
                  pins.map((entry, i) =>
                    i === index
                      ? { ...entry, icon: event.target.value as FarmMapPin["icon"] }
                      : entry,
                  ),
                )
              }
            >
              {PIN_ICONS.map((icon) => (
                <option key={icon.value} value={icon.value}>
                  {icon.label}
                </option>
              ))}
            </select>
          </label>

          <label className="lb-field">
            <span>Destination type</span>
            <select
              value={pin.target.kind}
              onChange={(event) => {
                const kind = event.target.value as FarmMapPin["target"]["kind"];
                const nextTarget: FarmMapPin["target"] =
                  kind === "CATEGORY"
                    ? { kind: "CATEGORY", categoryId: categories[0]?.id ?? "" }
                    : kind === "KITCHEN"
                      ? { kind: "KITCHEN" }
                      : kind === "SECTION"
                        ? {
                            kind: "SECTION",
                            sectionId: sections.find((s) => s.enabled)?.id ?? sections[0]?.id ?? "",
                          }
                        : { kind: "LINK", url: "" };
                updatePins(
                  pins.map((entry, i) => (i === index ? { ...entry, target: nextTarget } : entry)),
                );
              }}
            >
              <option value="CATEGORY">Product / menu category</option>
              <option value="KITCHEN">Rotisserie kitchen</option>
              <option value="SECTION">Page section</option>
              <option value="LINK">Custom URL</option>
            </select>
          </label>

          {pin.target.kind === "CATEGORY" && (
            <label className="lb-field">
              <span>Target category</span>
              <select
                value={pin.target.categoryId}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? {
                            ...entry,
                            target: { kind: "CATEGORY", categoryId: event.target.value },
                          }
                        : entry,
                    ),
                  )
                }
              >
                <option value="">Choose a category</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {pin.target.kind === "SECTION" && (
            <label className="lb-field">
              <span>Target section</span>
              <select
                value={pin.target.sectionId}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? {
                            ...entry,
                            target: { kind: "SECTION", sectionId: event.target.value },
                          }
                        : entry,
                    ),
                  )
                }
              >
                {sections
                  .filter((section) => section.enabled)
                  .map((section) => (
                    <option key={section.id} value={section.id}>
                      {section.name}
                    </option>
                  ))}
              </select>
            </label>
          )}

          {pin.target.kind === "LINK" && (
            <label className="lb-field">
              <span>Link URL</span>
              <input
                value={pin.target.url}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? { ...entry, target: { kind: "LINK", url: event.target.value } }
                        : entry,
                    ),
                  )
                }
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="lb-field">
              <span>Desktop X (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={pin.x}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? { ...entry, x: Math.max(0, Math.min(100, Number(event.target.value))) }
                        : entry,
                    ),
                  )
                }
              />
            </label>
            <label className="lb-field">
              <span>Desktop Y (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={pin.y}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? { ...entry, y: Math.max(0, Math.min(100, Number(event.target.value))) }
                        : entry,
                    ),
                  )
                }
              />
            </label>
            <label className="lb-field">
              <span>Mobile X (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={pin.mobileX ?? pin.x}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? {
                            ...entry,
                            mobileX: Math.max(0, Math.min(100, Number(event.target.value))),
                          }
                        : entry,
                    ),
                  )
                }
              />
            </label>
            <label className="lb-field">
              <span>Mobile Y (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={pin.mobileY ?? pin.y}
                onChange={(event) =>
                  updatePins(
                    pins.map((entry, i) =>
                      i === index
                        ? {
                            ...entry,
                            mobileY: Math.max(0, Math.min(100, Number(event.target.value))),
                          }
                        : entry,
                    ),
                  )
                }
              />
            </label>
          </div>
        </div>
      ))}
      {pins.length < 8 && (
        <button type="button" className="lb-add-button" onClick={addPin}>
          + Add map pin
        </button>
      )}
    </fieldset>
  );
}
