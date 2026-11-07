import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { parse } from "valibot";
import {
  createSection,
  defaultLandingSections,
} from "../../farm-management-backend/dist/services/landing-page-template.js";
import {
  blockLayouts,
  landingPageVariantUpdateSchema,
} from "../../farm-management-backend/dist/validation/landing-page.js";
import { installQaRoutes, makeQaState, qaTemplateIds } from "./landing-mobile-qa-fixtures.mjs";

const origin = process.env.LANDING_TEST_URL ?? "http://127.0.0.1:4184";
const typography = {
  heading: { fontFamily: "ROBOTO_MONO", fontWeight: 600, fontStyle: "italic" },
  body: { fontFamily: "LORA", fontWeight: 400, fontStyle: "normal" },
  label: { fontFamily: "OSWALD", fontWeight: 700, fontStyle: "italic" },
};
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const variantBlocks = (variant) => variant.sections.flatMap((section) => section.components);
const newContext = (width) =>
  browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });

function fixtureState(template, options) {
  const state = makeQaState(template, options);
  for (const block of variantBlocks(state.variant)) {
    if (block.type === "CATALOG") block.content.catalogItemRefs.splice(24);
  }
  return state;
}

async function assertFont(locator, family, weight, style) {
  await expect(locator).toHaveCSS("font-family", new RegExp(`Landing ${family}`));
  await expect(locator).toHaveCSS("font-weight", String(weight));
  await expect(locator).toHaveCSS("font-style", style);
}

async function assertNoOverflow(page) {
  const overflow = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    return {
      document: document.documentElement.scrollWidth,
      storefront: document.querySelector(".lp-storefront").scrollWidth,
      viewport,
    };
  });
  assert.ok(
    Math.max(overflow.document, overflow.storefront) <= overflow.viewport + 1,
    JSON.stringify(overflow),
  );
}

async function verifyPublic(template) {
  const state = fixtureState(template, { longCopy: true });
  state.variant.theme.background = { mode: "COLOR", color: state.variant.theme.backgroundColor };
  const blocks = variantBlocks(state.variant);
  const hero = blocks.find((block) => block.type === "HERO");
  hero.content.primaryLabel = "Explore the seasonal farm collection";
  const navigation = blocks.find((block) => block.type === "HEADER").content.navigation;
  if (navigation.length) navigation[0].label = "Explore our seasonal farm collection";
  for (const block of blocks) block.appearance = { ...block.appearance, typography };
  parse(landingPageVariantUpdateSchema, state.variant);

  const context = await newContext(320);
  try {
    await installQaRoutes(context, state, origin);
    const page = await context.newPage();
    const fonts = new Set();
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/landing-fonts/")) fonts.add(path);
    });
    await page.goto(`${origin}/site/${state.slug}`);
    const headline = page.locator(".lp-storefront h1");
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await assertFont(headline, "Roboto Mono", 600, "italic");
      await assertFont(page.locator(".lp-hero-copy > p").first(), "Oswald", 700, "italic");
      await assertFont(page.locator(".lp-hero-copy .lp-action").first(), "Oswald", 700, "italic");
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await assertNoOverflow(page);
      const clipped = await page
        .locator(
          ".lp-hero-copy h1, .lp-hero-copy .lp-action, .lp-product-info h3, .lp-desktop-nav a",
        )
        .evaluateAll((elements) =>
          elements
            .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.textContent),
        );
      assert.deepEqual(clipped, [], `${template} ${width}px clipped text`);
    }
    assert.ok([...fonts].some((path) => path.includes("roboto-mono-latin-wght-italic")));
    assert.ok([...fonts].some((path) => path.includes("oswald-latin-wght-normal")));
    assert.ok([...fonts].some((path) => path.includes("lora-latin-wght-normal")));
    assert.ok(
      [...fonts].every((path) => /^\/landing-fonts\/(roboto-mono|oswald|lora)\//.test(path)),
    );

    if (template === "everyday-boutique") {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.getByRole("button", { name: "Open navigation" }).click();
      let dialog = page.getByRole("dialog");
      await assertFont(dialog.getByRole("heading"), "Roboto Mono", 600, "italic");
      await assertFont(
        dialog.getByRole("navigation").getByRole("link").first(),
        "Oswald",
        700,
        "italic",
      );
      await dialog.getByRole("button", { name: "Close dialog" }).click();
      await page.getByRole("button", { name: "Choose options" }).first().click();
      dialog = page.getByRole("dialog");
      await assertFont(dialog.getByRole("heading"), "Roboto Mono", 600, "italic");
      await assertFont(dialog.getByRole("spinbutton"), "Oswald", 700, "italic");
      await dialog.getByRole("button", { name: "Close dialog" }).click();
      await page.getByRole("button", { name: /^Open cart/ }).click();
      dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "Your cart" })).not.toHaveCSS(
        "font-family",
        /Landing Roboto Mono/,
      );

      await context.route("**/landing-fonts/roboto-mono/**", (route) => route.abort());
      await page.reload();
      await assertFont(headline, "Roboto Mono", 600, "italic");
      await expect(headline).toBeVisible();
      assert.equal(
        await page.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].some(
            (font) => font.family.includes("Roboto Mono") && font.status === "loaded",
          );
        }),
        false,
      );
      await assertNoOverflow(page);
      console.log(
        "PASS header and catalog dialogs, shared cart isolation, and blocked-font fallback",
      );
    }
    console.log("PASS", template, "320/390/768/1440px, long copy, selected fonts only");
  } finally {
    await context.close();
  }
}

async function verifyLegacy() {
  const state = fixtureState();
  delete state.variant.schemaVersion;
  delete state.variant.template;
  delete state.variant.goal;
  const hero = variantBlocks(state.variant).find((block) => block.type === "HERO");
  hero.appearance = { ...hero.appearance, typography };
  const context = await newContext(768);
  try {
    await installQaRoutes(context, state, origin);
    const page = await context.newPage();
    await page.goto(`${origin}/site/${state.slug}`);
    await assertFont(
      page.getByRole("heading", { name: hero.content.title }),
      "Roboto Mono",
      600,
      "italic",
    );
    await assertFont(page.getByText(hero.content.body, { exact: true }), "Lora", 400, "normal");
    await assertFont(
      page.getByRole("link", { name: hero.content.primaryLabel, exact: true }),
      "Oswald",
      700,
      "italic",
    );
    console.log("PASS legacy public hero");
  } finally {
    await context.close();
  }
}

async function installEditorRoutes(context, state, readOnly = false) {
  const record = {
    _id: state.pageId,
    slug: state.slug,
    name: "Typography QA",
    siteTitle: "Typography QA",
    seoDescription: "",
    isPublished: false,
    revision: 1,
  };
  const owner = {
    id: "owner",
    name: "Owner",
    email: "owner@example.test",
    role: readOnly ? 1 : 0,
    isHighestRole: !readOnly,
    isApproved: true,
    emailVerified: true,
    status: "ACTIVE",
    permissions: readOnly ? ["landing-page:view"] : ["landing-page:view", "landing-page:edit"],
    businessName: "Typography QA",
  };
  await installQaRoutes(context, state, origin);
  await context.addInitScript((user) => {
    localStorage.setItem("miss-v-token", "isolated-fixture");
    localStorage.setItem("miss-v-user", JSON.stringify(user));
  }, owner);
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.resourceType() === "document" && url.origin === origin) return route.continue();
    const send = (json) => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
    if (path.endsWith("/auth/me")) return send({ owner });
    if (path.endsWith("/landing-page/templates")) return send({ templates: [], schemaVersion: 2 });
    if (path.endsWith("/landing-page/saved-templates")) return send({ items: [] });
    if (path.endsWith("/landing-page/pages")) return send({ items: [record] });
    if (path.endsWith(`/landing-page/pages/${state.pageId}`))
      return send({
        page: record,
        variants: [state.variant],
        catalogItems: state.catalog,
        menuItems: state.menuItems ?? [],
      });
    if (path.endsWith(`/variants/${state.variant._id}`) && request.method() === "PATCH") {
      assert.equal(readOnly, false, "Read-only fixture must never submit a write");
      const saved = parse(landingPageVariantUpdateSchema, request.postDataJSON());
      Object.assign(state.variant, saved, { revision: state.variant.revision + 1 });
      return send(state.variant);
    }
    return route.fallback();
  });
}

async function verifyEditor(width) {
  const state = fixtureState("bold-market");
  state.variant.theme.background = { mode: "COLOR", color: state.variant.theme.backgroundColor };
  state.variant.revision = 1;
  const hero = variantBlocks(state.variant).find((block) => block.type === "HERO");
  const context = await newContext(width);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    await installEditorRoutes(context, state);
    await page.goto(`${origin}/landing-page?page=${state.pageId}`);
    const frame = page.frameLocator("iframe.lb-preview-frame");
    const headline = frame.getByRole("heading", { name: hero.content.title, exact: true });
    const baseline = await headline.evaluate((element) => getComputedStyle(element).fontFamily);
    if (width < 768) await headline.click();
    else await page.getByRole("button", { name: /^Hero ·/ }).click();
    await page
      .getByRole("tab", { name: width < 768 ? "Appearance" : "Style", exact: true })
      .click();
    const picker = page.getByRole("combobox", { name: "Headings font" });
    await picker.click();
    await expect
      .poll(async () =>
        page.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].filter((face) => face.status === "loaded").length;
        }),
      )
      .toBeGreaterThanOrEqual(8);
    const option = page.getByRole("option", { name: "Playfair Display", exact: true });
    await expect(option).toHaveCSS("font-family", /Landing Playfair Display/);
    await option.click();
    await page.getByRole("combobox", { name: "Headings weight" }).selectOption("600");
    await page.getByRole("combobox", { name: "Headings style" }).selectOption("italic");
    await assertFont(headline, "Playfair Display", 600, "italic");
    await expect(frame.locator(".lp-hero-copy > p").last()).not.toHaveCSS(
      "font-family",
      /Landing Playfair Display/,
    );
    await expect(page.getByRole("heading", { name: "Typography" })).not.toHaveCSS(
      "font-family",
      /Landing Playfair Display/,
    );
    if (width >= 768) {
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(headline).not.toHaveCSS("font-style", "italic");
      await page.getByRole("button", { name: "Redo", exact: true }).click();
      await assertFont(headline, "Playfair Display", 600, "italic");
    }
    await expect
      .poll(() => variantBlocks(state.variant).find((b) => b.id === hero.id).appearance.typography)
      .toEqual({
        heading: { fontFamily: "PLAYFAIR_DISPLAY", fontWeight: 600, fontStyle: "italic" },
      });
    if (width >= 768) {
      await page.getByLabel(/^More actions for Hero/).click();
      await page.getByRole("button", { name: /^Duplicate Hero/ }).click();
      await expect
        .poll(() =>
          variantBlocks(state.variant)
            .filter((b) => b.type === "HERO")
            .map((b) => b.appearance.typography),
        )
        .toEqual(
          Array(2).fill({
            heading: { fontFamily: "PLAYFAIR_DISPLAY", fontWeight: 600, fontStyle: "italic" },
          }),
        );
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(headline).toHaveCount(1);
      await page.getByRole("button", { name: /^Hero ·/ }).click();
      await page.getByRole("tab", { name: "Style", exact: true }).click();
    }
    await page.getByRole("button", { name: "Reset headings to default", exact: true }).click();
    await expect(headline).toHaveCSS("font-family", baseline);
    if (width < 768) await page.getByRole("button", { name: /Back to canvas/ }).click();
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(page.locator('iframe[title^="Interactive landing page"]')).toBeVisible();
    await expect(headline).toHaveCSS("font-family", baseline);
    console.log("PASS", width, "editor picker, role isolation, reset, save and preview");
  } catch (error) {
    const frames = await Promise.all(
      page.frames().map(async (frame) => ({
        url: frame.url(),
        text: (await frame.locator("body").innerText()).slice(0, 500),
      })),
    );
    console.error({ frames, pageErrors, unexpectedApi: state.unexpectedApi });
    throw error;
  } finally {
    await context.close();
  }
}

const roleSelectors = {
  HEADER: [".lp-brand span", "small", ".lp-desktop-nav a"],
  HERO: ["h1,h2", ".lp-hero-copy > p:not(.lp-eyebrow)", ".lp-eyebrow,.lp-action"],
  TEXT: ["h2", "p", ""],
  CATALOG: [
    "h2,h3",
    ".lp-section-title p,.lp-product-info p:not(.lp-eyebrow)",
    "label,input,.lp-eyebrow,.lp-product-actions button",
  ],
  MENU: [
    "h2,h3",
    ".lp-section-title p,.lp-product-info p:not(.lp-eyebrow)",
    "label,input,.lp-eyebrow,.lp-product-actions button",
  ],
  GALLERY: ["h2", "", ""],
  CONTACT: ["h2", "p,.lp-contact-details a", ".lp-actions a"],
  CTA: ["h2", "p", ".lp-action"],
  FEATURES: ["h2,h3", "article p", "article a"],
  SHOWCASE: ["h2,h3", "p,dd", "dt,.lp-number,.lp-action"],
  MEDIA_STORY: ["h2", ".lp-story-copy p:not(.lp-eyebrow),figcaption", ".lp-story-copy > a"],
  TESTIMONIALS: ["h2", "blockquote,figcaption", "[role=img]"],
  FAQ: ["h2,summary", "details p", ""],
  FOOTER: [".lp-footer-brand", ".lp-footer-statement,small", "nav a"],
};

function layoutFixture(index) {
  const state = fixtureState("bold-market");
  const legacy = defaultLandingSections(null, []);
  const seeds = new Map(
    [
      ...legacy.flatMap((section) => section.components),
      ...qaTemplateIds.flatMap((template) => variantBlocks(fixtureState(template).variant)),
    ].map((block) => [block.type, block]),
  );
  const action = {
    label: "Explore the seasonal farm selection",
    target: { kind: "LINK", url: "https://example.test/collection" },
  };
  const mediaUrl = "/landing-assets/web/everyday-boutique/boutique-red-960.webp";
  const media = {
    url: mediaUrl,
    alt: "Sample product",
    focalPoint: { x: 0.5, y: 0.5 },
    aspectRatio: "AUTO",
  };
  const menuProduct = {
    ...state.catalog[0],
    key: `MENU_ITEM:${state.catalog[0].sourceId}`,
    sourceType: "MENU_ITEM",
    name: "Seasonal menu item",
    productType: "FOOD",
  };
  state.catalog.push(menuProduct);
  state.variant.theme.background = { mode: "COLOR", color: state.variant.theme.backgroundColor };
  state.variant.theme.motionLevel = "OFF";
  state.variant.commerce.contactBlockId = undefined;
  const typeList = Object.keys(roleSelectors);
  state.variant.sections = typeList.flatMap((type) => {
    const layouts = blockLayouts[type];
    const layout = layouts[index];
    if (!layout) return [];
    const base = seeds.get(type);
    const content = structuredClone(
      base?.content ?? { heading: "Gallery", mediaUrls: [mediaUrl], columns: 2 },
    );
    if ("body" in content) content.body = "Typography body sample";
    if (type === "HEADER")
      Object.assign(content, {
        logo: undefined,
        tagline: "Locally grown",
        navigation: [action],
        action,
        showCart: true,
      });
    if (type === "FOOTER")
      Object.assign(content, {
        statement: "Locally grown",
        legal: "Legal footer sample",
        links: [action],
      });
    if (type === "HERO")
      Object.assign(content, {
        eyebrow: "Welcome",
        primaryLabel: action.label,
        primaryUrl: "https://example.test/collection",
        secondaryLabel: "Contact us",
        secondaryUrl: "https://example.test/contact",
        missionText: "Our mission",
      });
    if (type === "CONTACT")
      Object.assign(content, {
        address: "The farm",
        hours: "Open at 8",
        phone: "+639171234567",
        email: "hello@example.test",
        mapUrl: "https://example.test",
      });
    if (type === "CATALOG")
      Object.assign(content, { catalogItemRefs: [], categoryBinding: { mode: "ALL_CATEGORIES" } });
    if (type === "MENU") Object.assign(content, { menuItemIds: [menuProduct.sourceId] });
    if (type === "GALLERY") Object.assign(content, { mediaUrls: [mediaUrl], media: [media] });
    if (type === "CTA")
      Object.assign(content, {
        buttonLabel: action.label,
        buttonUrl: "https://example.test/collection",
      });
    if (type === "FEATURES")
      content.items = [1, 2].map((n) => ({
        id: `feature-${n}`,
        icon: "leaf",
        title: `Feature ${n}`,
        body: "Feature description",
        action,
      }));
    if (type === "SHOWCASE")
      content.items = [1, 2].map((n) => ({
        id: `offering-${n}`,
        title: `Offering ${n}`,
        body: "Offering details",
        media,
        attributes: [{ label: "Season", value: "Summer" }],
        actions: [action],
      }));
    if (type === "MEDIA_STORY")
      Object.assign(content, {
        action,
        frames: [1, 2].map((n) => ({ id: `frame-${n}`, media, caption: `Story frame ${n}` })),
      });
    if (type === "TESTIMONIALS")
      Object.assign(content, {
        displayMode: layout,
        entries: [1, 2].map((n) => ({
          id: `quote-${n}`,
          quote: "Example quote",
          author: "Example customer",
          rating: 5,
          enabled: true,
        })),
      });
    if (type === "FAQ")
      content.items = [1, 2].map((n) => ({
        id: `faq-${n}`,
        question: `Question ${n}`,
        answer: "Sample answer",
      }));
    const id = `typography-${type.toLowerCase()}`;
    return [
      createSection(type, [
        {
          id,
          type,
          width: "FULL",
          enabled: true,
          content,
          appearance: { layout, typography, ...(type === "SHOWCASE" && { showNumbers: true }) },
        },
      ]),
    ];
  });
  parse(landingPageVariantUpdateSchema, state.variant);
  return state;
}

async function checkRoles(surface, blocks) {
  for (const block of blocks) {
    const wrapper = surface.locator(`[data-block-id="${block.id}"]`);
    const selectors = roleSelectors[block.type];
    for (const [index, selector] of selectors.entries()) {
      if (!selector) continue;
      const expected = [
        ["Roboto Mono", "600", "italic"],
        ["Lora", "400", "normal"],
        ["Oswald", "700", "italic"],
      ][index];
      const matches = wrapper.locator(selector);
      await expect(matches.first(), `${block.type} ${selector}`).toBeAttached();
      const actual = await matches.evaluateAll((elements) =>
        elements.map((el) => {
          const style = getComputedStyle(el);
          return [style.fontFamily, style.fontWeight, style.fontStyle];
        }),
      );
      for (const [family, weight, style] of actual) {
        assert.ok(
          family.includes(`Landing ${expected[0]}`),
          `${block.type} ${selector}: ${family}`,
        );
        assert.deepEqual([weight, style], expected.slice(1), `${block.type} ${selector}`);
      }
    }
  }
}

async function verifyLayouts() {
  for (
    let i = 0;
    i < Math.max(...Object.values(blockLayouts).map((layouts) => layouts.length));
    i++
  ) {
    const state = layoutFixture(i);
    const blocks = variantBlocks(state.variant);
    const context = await newContext(1440);
    try {
      await installEditorRoutes(context, state);
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      await page.goto(`${origin}/site/${state.slug}`);
      await checkRoles(page, blocks);
      await page.goto(`${origin}/landing-page?page=${state.pageId}`);
      const frame = page.frameLocator("iframe.lb-preview-frame");
      await checkRoles(frame, blocks);
      if (i === 0) {
        for (const block of blocks) {
          await frame
            .locator(`[data-block-id="${block.id}"] .lp-select-control`)
            .click({ force: true });
          await page.getByRole("tab", { name: "Style", exact: true }).click();
          await expect(page.getByRole("combobox", { name: "Headings font" })).toBeEnabled();
          await expect(page.getByRole("combobox", { name: "Body text weight" })).toBeEnabled();
          const labels = page.getByRole("combobox", { name: "Labels & buttons style" });
          if (block.type === "TEXT" || block.type === "FAQ") await expect(labels).toHaveCount(0);
          else await expect(labels).toBeEnabled();
        }
      }
      await page.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(page.locator('iframe[title^="Interactive landing page"]')).toBeVisible();
      await checkRoles(frame, blocks);
      console.log(
        "PASS layouts",
        blocks.map((block) => `${block.type}:${block.appearance.layout}`).join(", "),
      );
    } finally {
      await context.close();
    }
  }
}

async function verifyReadOnlyEditor() {
  const state = layoutFixture(0);
  const context = await newContext(1440);
  try {
    await installEditorRoutes(context, state, true);
    const page = await context.newPage();
    await page.goto(`${origin}/landing-page?page=${state.pageId}`);
    const frame = page.frameLocator("iframe.lb-preview-frame");
    await frame.getByRole("button", { name: "Select hero block" }).click({ force: true });
    await expect(page.getByRole("tab", { name: "Style", exact: true })).toBeDisabled();
    console.log("PASS read-only editor prevents typography changes");
  } finally {
    await context.close();
  }
}

try {
  if (process.argv.includes("--layouts")) {
    await verifyLayouts();
    await verifyReadOnlyEditor();
  } else if (!process.argv.includes("--editor")) {
    for (const template of qaTemplateIds) await verifyPublic(template);
    await verifyLegacy();
  }
  if (!process.argv.includes("--layouts")) {
    await verifyEditor(1440);
    await verifyEditor(390);
  }
} finally {
  await browser.close();
}
