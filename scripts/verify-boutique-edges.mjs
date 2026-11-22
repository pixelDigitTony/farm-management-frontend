import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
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
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } }),
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = { errors: [], passed: [] };
try {
  for (const mode of ["anchor", "bounded", "no-animation-api"]) {
    const state = makeQaState("everyday-boutique");
    if (mode === "bounded")
      state.variant.sections.find((s) =>
        s.components.some((b) => b.type === "HERO"),
      ).maxHeight = 600;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript((mode) => {
      Element.prototype.requestPointerLock = () => {};
      Element.prototype.setPointerCapture = () => {};
      Element.prototype.releasePointerCapture = () => {};
      if (mode === "no-animation-api") {
        Element.prototype.animate = undefined;
        Element.prototype.getAnimations = undefined;
      }
    }, mode);
    await installQaRoutes(context, state, origin);
    const page = await context.newPage();
    page.on("pageerror", (e) => results.errors.push(e.message));
    await page.goto(`${origin}/site/${state.slug}${mode === "anchor" ? "#collection" : ""}`);
    await page.locator(".lp-lookbook").waitFor({ state: "attached" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    const hero = page.locator(".lp-lookbook");
    if (mode === "anchor") {
      assert.equal(
        await hero.getAttribute("data-boutique-pin"),
        "true",
        "Anchor entry did not reserve hero scroll space",
      );
      assert((await page.evaluate(() => scrollY)) > 900);
      assert.equal(
        await hero
          .locator("[data-boutique-frame]")
          .evaluateAll((nodes) =>
            nodes.some((n) => n.getAnimations().some((a) => a.playState === "running")),
          ),
        false,
      );
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(2500);
      const pose = await hero
        .locator("[data-boutique-frame]")
        .first()
        .evaluate((n) => getComputedStyle(n).transform);
      await hero.evaluate((n) => scrollTo(0, n.getBoundingClientRect().top + scrollY));
      await page.waitForTimeout(100);
      assert.equal(
        await hero
          .locator("[data-boutique-frame]")
          .first()
          .evaluate((n) => getComputedStyle(n).transform),
        pose,
        "Entrance and scroll origin disagree",
      );
    } else if (mode === "bounded") {
      assert.equal(await hero.getAttribute("data-boutique-pin"), "false");
      assert(
        await hero.evaluate((n) => {
          const section = n.closest("section");
          return section.scrollHeight > section.clientHeight;
        }),
      );
    } else {
      assert.equal(await hero.getAttribute("data-boutique-pin"), null);
      await page
        .locator(".lp-cabinet")
        .first()
        .getByRole("button", { name: "Next product in Harvest" })
        .click();
      assert.match(await page.locator(".lp-cabinet-position").first().innerText(), /02/);
    }
    results.passed.push(mode);
    await context.close();
  }
  assert.deepEqual(results.errors, []);
  console.log(JSON.stringify(results));
} finally {
  await writeFile(`${out}/edges.json`, JSON.stringify(results, null, 2));
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
