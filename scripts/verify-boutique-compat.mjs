import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { installQaRoutes, makeQaState } from "./landing-mobile-qa-fixtures.mjs";

const out = fileURLToPath(
  new URL(
    "../../design/boutique-classic-motion-storyboard-2026-11-14/evidence/implementation/",
    import.meta.url,
  ),
);
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = { errors: [], coverage: [], content: [], compatibility: [] };
const media = {
  url: "/landing-assets/web/everyday-boutique/boutique-dots-960.webp",
  alt: "Isolated sample",
  focalPoint: { x: 0.5, y: 0.5 },
  aspectRatio: "PORTRAIT",
};
const block = (type, content) => ({
  id: `qa-extra-${type}`,
  type,
  enabled: true,
  width: "FULL",
  content,
});
function populate(state) {
  const existing = state.variant.sections.flatMap((s) => s.components);
  existing.find((b) => b.type === "TESTIMONIALS").content.entries = [
    {
      id: "sample",
      quote: "Isolated sample quotation for browser verification.",
      author: "QA fixture",
      enabled: true,
    },
  ];
  const candidates = [
    "farm-and-market",
    "architectural-escape",
    "editorial-studio",
    "bold-market",
  ].flatMap((id) => makeQaState(id).variant.sections.flatMap((s) => s.components));
  const menuId = "507f1f77bcf86cd799439141";
  state.catalog.push({
    ...state.catalog[0],
    key: `MENU_ITEM:${menuId}`,
    sourceType: "MENU_ITEM",
    sourceId: menuId,
    name: "Sample menu item",
    category: "Menu",
    variants: [],
  });
  const extras = [
    block("TEXT", {
      heading: "An editorial interlude",
      body: "Sample copy for layout verification. ".repeat(8),
      alignment: "LEFT",
    }),
    block("MENU", {
      heading: "The menu",
      body: "Sample menu entries",
      menuItemIds: [menuId],
      columns: 2,
      displayMode: "VERTICAL",
    }),
    block("GALLERY", {
      heading: "Inside the collection",
      mediaUrls: [],
      media: [media, { ...media, url: media.url.replace("dots", "pink") }],
      columns: 2,
    }),
    ...["SHOWCASE", "MEDIA_STORY", "FAQ"].map((type) =>
      structuredClone(candidates.find((b) => b.type === type)),
    ),
  ];
  for (const extra of extras) {
    assert(extra, "Missing optional fixture");
    delete extra.motion;
    if (extra.type === "FAQ")
      extra.content.items = [
        {
          id: "qa-question",
          question: "How do I order?",
          answer: "Use the existing collection and checkout.",
        },
      ];
    state.variant.sections.splice(-1, 0, {
      ...state.variant.sections[2],
      id: `section-${extra.type}`,
      name: extra.type,
      components: [extra],
    });
  }
  return state;
}
async function open(state, width, height, reducedMotion = "no-preference", prepare) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
  await context.addInitScript(() => {
    Element.prototype.requestPointerLock = () => {};
    Element.prototype.setPointerCapture = () => {};
    Element.prototype.releasePointerCapture = () => {};
    window.tracks = [];
    const original = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const a = original.call(this, frames, options);
      window.tracks.push({
        type: this.closest("[data-lp-block-type]")?.dataset.lpBlockType,
        role: this.dataset.lpMotion,
        duration: a.effect.getTiming().duration,
      });
      return a;
    };
  });
  await installQaRoutes(context, state, origin);
  await prepare?.(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => results.errors.push(error.message));
  await page.goto(`${origin}/site/${state.slug}`);
  await page.locator("[data-lp-motion-section]").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}
try {
  for (const [width, height] of [
    [1920, 1080],
    [768, 1024],
  ]) {
    const state = populate(makeQaState("everyday-boutique"));
    const { context, page } = await open(state, width, height);
    const types = [
      ...new Set(state.variant.sections.flatMap((s) => s.components.map((b) => b.type))),
    ];
    assert.equal(types.length, 14);
    for (const type of types) {
      const node = page.locator(`[data-lp-block-type="${type}"]`).first();
      await node.scrollIntoViewIfNeeded();
      if (type === "FAQ") await node.locator("summary").first().click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/block-${type}-${width}-moving.png` });
      await page.waitForTimeout(1650);
      await page.screenshot({ path: `${out}/block-${type}-${width}-settled.png` });
      const roles = await page.evaluate(
        (type) => [
          ...new Set(
            window.tracks
              .filter((t) => t.type === type)
              .map((t) => t.role)
              .filter(Boolean),
          ),
        ],
        type,
      );
      assert(roles.length >= 2, `${type}: insufficient independent parts ${roles}`);
      results.coverage.push({ width, type, roles });
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await context.close();
  }
  for (const count of [0, 1, 2, 3, 5]) {
    const state = makeQaState("everyday-boutique", { longCopy: true });
    const hero = state.variant.sections.flatMap((s) => s.components).find((b) => b.type === "HERO");
    const source = hero.content.stripMedia;
    hero.content.stripMedia = Array.from({ length: count }, (_, i) => source[i % source.length]);
    const { context, page } = await open(state, 360, 640, "reduce");
    assert.equal(await page.locator("[data-boutique-frame]").count(), Math.min(count, 4));
    assert.equal(await page.locator(".lp-lookbook-more > div").count(), Math.max(0, count - 4));
    assert.equal(await page.locator(".lp-lookbook").getAttribute("data-boutique-pin"), null);
    const ordering = await page.locator(".lp-lookbook").evaluate((node) => {
      const photos = node.querySelector(".lp-lookbook-photos").getBoundingClientRect(),
        copy = node.querySelector(".lp-lookbook-copy > p:not(.lp-eyebrow)").getBoundingClientRect(),
        title = node.querySelector("h1").getBoundingClientRect();
      return {
        titleBottom: title.bottom,
        photoTop: photos.top,
        photoBottom: photos.bottom,
        copyTop: copy.top,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    assert.equal(ordering.overflow, 0);
    if (count) {
      assert(ordering.photoTop >= ordering.titleBottom);
      assert(ordering.copyTop >= ordering.photoBottom);
    }
    await page.screenshot({ path: `${out}/long-copy-${count}-photos.png` });
    results.content.push({ count, ...ordering });
    await context.close();
  }
  for (const mode of ["historical", "missing-style", "off", "explicit-none", "legacy-adopted"]) {
    const state = makeQaState("everyday-boutique", mode === "historical" ? { revision: 4 } : {});
    if (mode === "missing-style") delete state.variant.theme.motionStyle;
    if (mode === "off") state.variant.theme.motionLevel = "OFF";
    if (mode === "explicit-none")
      for (const s of state.variant.sections)
        for (const b of s.components)
          b.motion = { preset: "NONE", durationMs: 1600, mobile: "STATIC", intensity: "SUBTLE" };
    if (mode === "legacy-adopted") state.variant.schemaVersion = 1;
    const { context, page } = await open(state, 390, 844);
    const adopted = mode === "off";
    assert.equal(await page.locator(".lp-lookbook").count(), adopted ? 1 : 0);
    if (mode === "legacy-adopted")
      assert(
        (await page.locator("[data-boutique-scene]").count()) > 0,
        "Legacy compatible blocks did not adopt motion",
      );
    if (mode === "off" || mode === "explicit-none")
      assert.equal(await page.evaluate(() => window.tracks.filter((t) => t.role).length), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    results.compatibility.push(mode);
    await context.close();
  }
  {
    const state = makeQaState("everyday-boutique");
    for (const block of state.variant.sections.flatMap((s) => s.components))
      if (block.type === "CATALOG")
        block.content.catalogItemRefs = block.content.catalogItemRefs.slice(0, 24);
    const { context, page } = await open(state, 1440, 900);
    for (const width of [1440, 1024, 768, 390, 320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(200);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        0,
        `Resize overflow at ${width}`,
      );
    }
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const iframe = document.createElement("iframe");
          iframe.id = "boutique-preview";
          iframe.style.cssText =
            "position:fixed;inset:0;z-index:10000;width:390px;height:844px;border:0";
          const ready = (event) => {
            if (event.source === iframe.contentWindow && event.data?.type === "LP_READY") {
              window.removeEventListener("message", ready);
              resolve();
            }
          };
          window.addEventListener("message", ready);
          iframe.src = "/landing-preview?nonce=boutique-qa";
          document.body.append(iframe);
        }),
    );
    const payload = {
      draft: state.variant,
      catalogItems: state.catalog,
      menuItems: [],
      mode: "EDIT",
    };
    const send = (payload) =>
      page.evaluate(
        (payload) =>
          document
            .querySelector("#boutique-preview")
            .contentWindow.postMessage(
              { type: "LP_DOCUMENT", nonce: "boutique-qa", payload },
              location.origin,
            ),
        payload,
      );
    const frame = page.frames().find((f) => f.url().includes("nonce=boutique-qa"));
    await send(payload);
    await frame.locator(".lp-lookbook").waitFor();
    assert.equal(await frame.evaluate(() => window.tracks.filter((t) => t.role).length), 0);
    await send({ ...payload, mode: "PREVIEW" });
    await frame.waitForFunction(() => window.tracks.some((t) => t.type === "HERO"));
    await frame.waitForTimeout(2500);
    const before = await frame.evaluate(
      () => window.tracks.filter((t) => t.type === "HERO").length,
    );
    await send({ ...payload, mode: "PREVIEW", motionReplay: 1 });
    await frame.waitForFunction(
      (before) => window.tracks.filter((t) => t.type === "HERO").length > before,
      before,
    );
    const cabinet = frame.locator(".lp-cabinet").first();
    await cabinet.getByRole("button", { name: "Next product in Harvest" }).click();
    const selected = await cabinet
      .locator('[data-cabinet-active="true"] article')
      .getAttribute("id");
    await send({ ...payload, mode: "PREVIEW", motionOff: true, motionReplay: 1 });
    await frame.waitForFunction(
      () => document.querySelector(".lp-cabinet")?.dataset.cabinetStatic === "true",
    );
    assert.equal(
      await cabinet.locator('[data-cabinet-active="true"] article').getAttribute("id"),
      selected,
      "Preview Off reset shopping selection",
    );
    results.preview = { edit: "static", replay: true, off: true, selectionPreserved: true };
    await context.close();
  }
  {
    const state = makeQaState("everyday-boutique");
    const { context, page } = await open(state, 1440, 900, "no-preference", (context) =>
      context.route("**/landing-assets/web/everyday-boutique/boutique-red*", (route) =>
        route.abort(),
      ),
    );
    await page.waitForFunction(
      () => document.querySelector(".lp-lookbook")?.dataset.photoCount === "3",
    );
    await page.evaluate(() => {
      const hero = document.querySelector(".lp-lookbook");
      scrollTo(0, hero.getBoundingClientRect().top + scrollY + innerHeight * 0.8);
    });
    await page.waitForTimeout(100);
    assert.equal(
      await page
        .locator("[data-boutique-frame]")
        .evaluateAll((nodes) =>
          nodes.some((node) =>
            node
              .getAnimations()
              .some(
                (animation) =>
                  animation.playState === "running" &&
                  animation.effect.getTiming().duration === 2000,
              ),
          ),
        ),
      false,
      "Early scroll kept the entrance running",
    );
    await page.screenshot({ path: `${out}/failed-photo-spread.png` });
    results.failedPhotoReflow = true;
    results.earlyScroll = true;
    await context.close();
  }
  assert.deepEqual(results.errors, []);
  console.log(
    JSON.stringify({
      blocks: results.coverage.length,
      content: results.content.length,
      compatibility: results.compatibility,
      errors: results.errors,
    }),
  );
} finally {
  await writeFile(`${out}/compatibility.json`, JSON.stringify(results, null, 2));
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
