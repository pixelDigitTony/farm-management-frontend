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
const result = { browser: browser.version(), cases: [], errors: [] };
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [360, 640],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: width < 768,
    });
    await context.addInitScript(() => {
      Element.prototype.requestPointerLock = () => {};
      Element.prototype.setPointerCapture = () => {};
      Element.prototype.releasePointerCapture = () => {};
      window.boutiqueTracks = [];
      const original = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        const animation = original.call(this, frames, options);
        if (this.closest?.("[data-boutique-scene]") || this.hasAttribute?.("data-boutique-frame"))
          window.boutiqueTracks.push({ element: this, animation, frames, options });
        return animation;
      };
    });
    const state = makeQaState("everyday-boutique");
    const looks = ["boutique-red", "boutique-dots", "boutique-pink", "boutique-sequin"];
    for (const [index, item] of state.catalog.entries())
      item.mediaUrls = [`/landing-assets/web/everyday-boutique/${looks[index % 4]}-960.webp`];
    // Two matching products exercise the short cabinet without changing the larger collection.
    for (const index of [0, 5]) state.catalog[index].description += " Cabinet pair.";
    state.catalog[5].category = state.catalog[0].category;
    state.catalog[5].categoryId = state.catalog[0].categoryId;
    const testimonials = state.variant.sections
      .flatMap((s) => s.components)
      .find((b) => b.type === "TESTIMONIALS");
    testimonials.content.entries = [
      {
        id: "quote-one",
        enabled: true,
        quote: "Isolated sample customer quotation for motion verification.",
        author: "QA fixture",
      },
      {
        id: "quote-two",
        enabled: true,
        quote: "A second isolated quotation tests the paper rail.",
        author: "QA fixture two",
      },
    ];
    await installQaRoutes(context, state, origin);
    const page = await context.newPage();
    page.on("pageerror", (e) => result.errors.push(e.message));
    await page.goto(`${origin}/site/${state.slug}`);
    await page.locator(".lp-lookbook").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${out}/opening-${width}.png` });
    await page.waitForTimeout(2450);
    await page.screenshot({ path: `${out}/resolved-${width}.png` });
    const initial = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      hero: document.querySelector(".lp-lookbook")?.getBoundingClientRect().toJSON(),
      pin: document.querySelector(".lp-lookbook")?.dataset.boutiquePin,
      tracks: window.boutiqueTracks.map(({ element, options, frames }) => ({
        role: element.dataset.lpMotion,
        frame: element.hasAttribute("data-boutique-frame"),
        owner: element.closest("[data-boutique-scene]")?.dataset.boutiqueScene,
        options,
        frames,
      })),
    }));
    const scrollTransforms = new Map();
    for (const fraction of [0.25, 0.37, 0.5, 0.75, 1, 0.5, 0.25]) {
      await page.evaluate((fraction) => {
        const hero = document.querySelector(".lp-lookbook");
        window.scrollTo(
          0,
          hero.getBoundingClientRect().top +
            scrollY +
            (hero.dataset.boutiquePin === "true" ? innerHeight * 1.6 : innerHeight * 0.7) *
              fraction,
        );
      }, fraction);
      await page.waitForTimeout(150);
      if (width === 1440 && fraction === 0.37) {
        const lineTravel = await page
          .locator(".lp-lookbook-title .lp-boutique-line-mask")
          .evaluateAll((lines) =>
            lines.map((line) => parseFloat(getComputedStyle(line).translate)),
          );
        assert(
          lineTravel[0] < -20 && lineTravel[1] > 20,
          "Heading lines did not part in opposite directions",
        );
      }
      const pose = await page
        .locator("[data-boutique-frame]")
        .first()
        .evaluate((node) => getComputedStyle(node).transform);
      if (scrollTransforms.has(fraction))
        assert.equal(
          pose,
          scrollTransforms.get(fraction),
          "Reverse scrolling changed the authored hero pose",
        );
      scrollTransforms.set(fraction, pose);
      await page.screenshot({ path: `${out}/hero-${width}-${fraction * 100}.png` });
    }
    const cabinets = page.locator(".lp-cabinet");
    assert.equal(await cabinets.count(), 3, "All must show a cabinet for each category");
    assert(await cabinets.evaluateAll((rows) => rows.every((row, index) => {
      const bounds = row.getBoundingClientRect();
      const stage = row.querySelector(".lp-cabinet-stage").getBoundingClientRect();
      const rail = row.querySelector(".lp-garment-rail").getBoundingClientRect();
      const pager = row.querySelector(".lp-cabinet-controls")?.getBoundingClientRect();
      return stage.width >= bounds.width - 1 && rail.width > stage.width * 0.95 &&
        row.querySelector("h3").getBoundingClientRect().bottom < stage.top &&
        (!pager || pager.top >= stage.bottom) &&
        (!rows[index + 1] || rows[index + 1].getBoundingClientRect().top >= bounds.bottom);
    })), "Expected one full-width rack per row with heading above and pager below");
    const cabinet = cabinets.first(),
      stage = cabinet.locator(".lp-cabinet-stage");
    const rackTrack = (index) => cabinets.nth(index).locator(".lp-garment-cart");
    const dock = await cabinet.evaluate((row) => {
      const top = row.closest(".lp-catalog").getBoundingClientRect().top;
      return scrollY + top - Math.max(0, innerHeight - (row.getBoundingClientRect().bottom - top)) / 2;
    });
    await page.evaluate((top) => scrollTo({top, behavior:"instant"}), dock - height * 0.48);
    await page.mouse.move(width / 2, height * 0.5);
    await page.mouse.wheel(0, Math.round(height * 0.28));
    await page.waitForFunction((top) => Math.abs(scrollY - top) < 2, dock);
    await page.waitForFunction(() => {
      const cart = document.querySelector(".lp-garment-cart");
      return getComputedStyle(cart).transform === "none";
    });
    assert.equal(await rackTrack(1).getAttribute("data-roll"), "waiting");
    await rackTrack(1).locator("..").evaluate((node) => node.scrollIntoView({block:"center",behavior:"instant"}));
    await page.waitForFunction(() => {
      const rack = document.querySelectorAll(".lp-garment-cart")[1];
      if (!rack) return false;
      const transform = getComputedStyle(rack).transform;
      return transform !== "none" && new DOMMatrixReadOnly(transform).m41 < -10 && rack.getAnimations().length > 0;
    });
    await page.screenshot({ path: `${out}/rack-scroll-entry-${width}.png` });
    const exit = await page.locator(".lp-category-cabinets").evaluate((rows) => {
      const next = rows.closest("[data-lp-motion-section]").nextElementSibling;
      return {
        tail: scrollY + rows.getBoundingClientRect().bottom - innerHeight,
        next: Math.min(document.scrollingElement.scrollHeight - innerHeight, scrollY + next.getBoundingClientRect().top -
          Math.max(0, innerHeight - next.getBoundingClientRect().height) / 2),
      };
    });
    await page.evaluate((top) => scrollTo({top, behavior:"instant"}), exit.tail);
    await page.waitForTimeout(1750);
    await page.mouse.wheel(0, Math.round(height * 0.16));
    await page.waitForFunction(() => {
      const cart = document.querySelector('[data-roll="departed"]');
      return cart && new DOMMatrixReadOnly(getComputedStyle(cart).transform).m41 > cart.offsetWidth * 0.25;
    });
    await page.screenshot({ path: `${out}/rack-scroll-exit-${width}.png` });
    await page.waitForFunction((top) => Math.abs(scrollY - top) < 3, exit.next);
    await cabinet.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1800);
    const initialProduct = await cabinet
      .locator('[data-cabinet-active="true"] article')
      .getAttribute("id");
    const otherProduct = await cabinets
      .nth(1)
      .locator('[data-cabinet-active="true"] article')
      .getAttribute("id");
    await cabinet.getByRole("button", { name: "Next product in Harvest" }).click();
    await page.waitForTimeout(450);
    const moving = await cabinet
      .locator('[data-cabinet-active="true"]')
      .evaluate((node) => getComputedStyle(node).transform);
    assert(
      (await cabinet.locator('[data-cabinet-active="true"] article').getAttribute("id")) !==
        initialProduct,
    );
    assert.equal(
      await cabinets.nth(1).locator('[data-cabinet-active="true"] article').getAttribute("id"),
      otherProduct,
      "Categories shared their selection",
    );
    assert(
      (await cabinet.evaluate(
        (node) =>
          node.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
      )) >= 2,
      "Background products did not move",
    );
    await page.screenshot({ path: `${out}/cabinet-moving-${width}.png` });
    await page.waitForTimeout(1300);
    assert.notEqual(
      await cabinet
        .locator('[data-cabinet-active="true"]')
        .evaluate((node) => getComputedStyle(node).transform),
      moving,
    );
    await page.screenshot({ path: `${out}/cabinet-settled-${width}.png` });
    assert.equal(
      await cabinet.locator(".lp-cabinet-slot[inert] .lp-product-actions:visible").count(),
      0,
      "Background cards display misleading purchase controls",
    );
    await stage.focus();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await cabinet.locator('[data-cabinet-active="true"] article').getAttribute("id"),
      initialProduct,
      "Keyboard wraparound failed",
    );
    await cabinet.getByRole("button", { name: "Next product in Harvest" }).click();
    await cabinet.getByRole("button", { name: "Previous product in Harvest" }).click();
    assert.equal(
      await cabinet.locator('[data-cabinet-active="true"] article').getAttribute("id"),
      initialProduct,
      "Rapid reversal queued stale movement",
    );
    if (width < 768) {
      const box = await stage.boundingBox();
      const client = await context.newCDPSession(page);
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width * 0.7, y: box.y + 100 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: box.x + box.width * 0.25, y: box.y + 100 }],
      });
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await client.detach();
      assert.notEqual(
        await cabinet.locator('[data-cabinet-active="true"] article').getAttribute("id"),
        initialProduct,
        "Touch swipe did not browse",
      );
    }
    const selectedHarvest = await cabinet
      .locator('[data-cabinet-active="true"] article')
      .getAttribute("id");
    const filters = page.getByRole("navigation", { name: "Collection categories" });
    await filters.evaluate((node) => node.scrollIntoView({block:"start",behavior:"instant"}));
    await page.waitForTimeout(1750);
    await filters.getByRole("button", { name: "Pantry", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".lp-category-cabinets").inert);
    assert.equal(await cabinets.count(), 3, "Outgoing racks must clear before the filter swaps rows");
    await filters.getByRole("button", { name: "Textiles", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".lp-cabinet").length === 1);
    assert.equal(await cabinets.first().getAttribute("data-cabinet-category"), "Textiles");
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".lp-garment-cart")).transform === "none");
    await page.screenshot({ path: `${out}/rack-filtered-${width}.png` });
    assert.equal(await cabinets.count(), 1);
    assert.equal(
      await cabinets.first().locator(".lp-cabinet-controls").count(),
      0,
      "One item category should not have navigation",
    );
    await cabinets.first().getByRole("button", { name: "Choose options" }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === "Choose options",
      undefined,
      { timeout: 5000 },
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Choose options" })
        .evaluate((node) => node === document.activeElement),
      true,
      "Quick view did not restore focus",
    );
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".lp-cabinet").length === 3);
    assert.equal(
      await cabinet.locator('[data-cabinet-active="true"] article').getAttribute("id"),
      selectedHarvest,
      "Changing categories discarded another shelf's selection",
    );
    await page.getByPlaceholder("Search products").fill("Fixture product 04");
    assert.equal(await cabinets.count(), 1);
    await page.getByPlaceholder("Search products").fill("missing-cabinet-product");
    assert.equal(await cabinets.count(), 0);
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    assert.equal(await cabinets.count(), 3);

    await page.getByPlaceholder("Search products").fill("Cabinet pair");
    assert.equal(await cabinets.count(), 1);
    await stage.scrollIntoViewIfNeeded();
    const stageHeight = await stage.evaluate((node) => node.offsetHeight);
    await cabinet.getByRole("button", { name: "Next product in Harvest" }).click();
    const midExchange = await stage.evaluate((node) => {
      const slots = [...node.querySelectorAll(".lp-cabinet-slot")];
      const tracks = slots.map((slot) => slot.getAnimations()[0]);
      for (const track of tracks)
        if (track) {
          track.pause();
          track.currentTime = 650;
        }
      return {
        durations: tracks.map((track) => track?.effect.getTiming().duration),
        widths: slots.map((slot) => slot.getBoundingClientRect().width),
        centers: slots.map((slot) => {
          const bounds = slot.getBoundingClientRect();
          return bounds.x + bounds.width / 2;
        }),
        height: node.offsetHeight,
      };
    });
    assert.deepEqual(midExchange.durations, [1600, 1600]);
    assert.equal(midExchange.height, stageHeight, "The cabinet jumped during navigation");
    assert(
      Math.abs(midExchange.centers[0] - midExchange.centers[1]) >
        Math.min(...midExchange.widths) * 0.35,
      "Two-item cabinet crossed both cards through the same foreground lane",
    );
    await cabinet.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.screenshot({ path: `${out}/cabinet-pair-${width}.png` });
    await stage.focus();
    await page.keyboard.press("Tab");
    assert(
      await stage.evaluate((node) => {
        const control = document.activeElement;
        const active = node.querySelector('[data-cabinet-active="true"]');
        if (!active?.contains(control)) return false;
        const frame = node.getBoundingClientRect();
        const button = control.getBoundingClientRect();
        return button.left >= frame.left && button.right <= frame.right;
      }),
      "Keyboard focus did not bring the moving purchase action into view",
    );
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    for (const scene of ["arrivals", "notes", "voices", "invitation", "contact", "imprint"]) {
      await page.locator(`[data-boutique-scene="${scene}"]`).scrollIntoViewIfNeeded();
      await page.waitForTimeout(2400);
      await page.screenshot({ path: `${out}/${scene}-${width}.png` });
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.equal(overflow, 0, `Page overflow at ${width}`);
    assert(
      await page.evaluate(() =>
        window.boutiqueTracks.some(
          (t) => t.element.dataset.lpMotion === "surface" && t.frames[0].clipPath?.includes("100%"),
        ),
      ),
      "Missing zero-width action reveal",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(150);
    assert(
      (await page.locator(".lp-lookbook").getAttribute("data-boutique-pin")) === null,
      "Reduced motion retained pin spacing",
    );
    await cabinets.first().getByRole("button", { name: "Next product in Harvest" }).click();
    assert.equal(
      await cabinets
        .first()
        .locator(".lp-cabinet-slot")
        .first()
        .evaluate((node) => getComputedStyle(node).transitionDuration),
      "0s",
    );
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `${out}/reduced-${width}.png` });
    result.cases.push({ width, height, initial, overflow });
    await context.close();
  }
  assert.equal(result.errors.length, 0, result.errors.join("\n"));
  await writeFile(`${out}/browser.json`, JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      cases: result.cases.map((c) => ({
        width: c.width,
        overflow: c.overflow,
        pin: c.initial.pin,
        tracks: c.initial.tracks.length,
      })),
      errors: result.errors,
      out,
    }),
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
