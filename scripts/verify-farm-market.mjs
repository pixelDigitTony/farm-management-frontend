import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createLandingPreset } from "../../farm-management-backend/dist/services/landing-presets.js";

const origin = process.env.LANDING_TEST_URL ?? "http://127.0.0.1:4181";
const output = "test-results/farm-market";
await mkdir(output, { recursive: true });
const catalog = [
  "Pork ribs",
  "Liempo",
  "Pork shoulder",
  "Pork adobo",
  "Grilled liempo",
  "Lechon kawali",
  "Tomatoes",
  "Eggplant",
  "Pechay",
].map((name, i) => {
  const sourceId = (100 + i).toString().padStart(24, "a");
  return {
    name,
    sourceType: "PRODUCT",
    sourceId,
    key: "PRODUCT:" + sourceId,
    categoryId: (1 + Math.floor(i / 3)).toString().padStart(24, "b"),
    category: ["Fresh cuts", "Cooked cuts", "Vegetables"][Math.floor(i / 3)],
    mediaUrls: ["/qa-food/" + i + ".webp"],
    description: [
      "1 kg · Bone-in slab",
      "1 kg · Marbled belly",
      "1 kg · Kasim roast cut",
      "500 g · Soy and bay braised",
      "500 g · Charcoal-grilled",
      "500 g · Crisp pork belly",
      "1 kg · Vine-ripened",
      "500 g · Native talong",
      "1 bundle · Morning cut",
    ][i],
    productType: "OTHER",
    variants: [],
    isAvailable: true,
    isFeatured: i % 3 === 1,
    price: [380, 360, 340, 320, 350, 380, 95, 85, 65][i],
  };
});
const variant = {
  _id: "variant",
  ...createLandingPreset("farm-and-market", 4, "SHOP", { businessName: "Miss V" }, catalog),
};

const food = await readFile("../design/farm-market-chillers/storyboard/assets/food.webp");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const failures = [];
try {
  const canvas = await browser.newPage();
  const photos = await canvas.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/webp;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    return Array.from({ length: 9 }, (_, i) => {
      c.getContext("2d").drawImage(
        img,
        ((i % 3) * img.width) / 3,
        (Math.floor(i / 3) * img.height) / 3,
        img.width / 3,
        img.height / 3,
        0,
        0,
        512,
        512,
      );
      return c.toDataURL("image/webp").split(",")[1];
    });
  }, food.toString("base64"));
  await canvas.close();
  async function open(
    width,
    height,
    reduce = true,
    doc = variant,
    items = catalog,
    fallback = false,
  ) {
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 700,
      reducedMotion: reduce ? "reduce" : "no-preference",
    });
    p.setDefaultTimeout(8000);
    if (fallback)
      await p.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.includes("webgl") ? null : original.call(this, type, ...args);
        };
      });
    p.on("pageerror", (e) => failures.push(e.message));
    p.on("response", (res) => {
      if (res.status() >= 400) failures.push(res.url() + " " + res.status());
    });
    await p.route("**/*", (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.pathname.endsWith("/public/landing-pages/demo-store"))
        return route.fulfill({
          json: {
            slug: "demo-store",
            siteTitle: "Miss V",
            seoDescription: "",
            variant: doc,
            catalogItems: items,
            menuItems: [],
            serverTime: new Date().toISOString(),
          },
        });
      if (fallback && /\/(valley(-phone)?|frame-board)\.webp$/.test(u.pathname))
        return route.abort();
      if (u.pathname.startsWith("/qa-food/"))
        return route.fulfill({
          body: Buffer.from(photos[Number(u.pathname.split("/").pop().split(".")[0])], "base64"),
          contentType: "image/webp",
        });
      if (u.pathname.startsWith("/api/") || u.origin !== origin) return route.fulfill({ json: {} });
      return route.continue();
    });
    await p.goto(origin + "/site/demo-store");
    await p
      .locator(".lp-farm-stalls")
      .waitFor()
      .catch(async (e) => {
        console.log((await p.locator("body").innerText()).slice(0, 400), failures);
        throw e;
      });
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((i) => i.loading !== "lazy")
          .map((i) => i.decode().catch(() => {})),
      );
    });
    return p;
  }
  const sizes = [
    [1440, 900],
    [390, 844],
    [320, 568],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [360, 640],
    [912, 850],
    [1366, 768],
    [640, 400],
  ];
  const checks = [];
  for (const [width, height] of sizes) {
    const p = await open(width, height);
    for (const [name, selector] of Object.entries({
      hero: ".lp-farm-hero",
      featured: ".lp-farm-featured",
      fresh: ".lp-farm-counter",
      spit: ".lp-farm-spit",
      cooked: "[data-vessel=CHAFING_DISH]",
      vegetables: "[data-vessel=BASKET]",
      order: ".lp-farm-order",
    })) {
      const target = p.locator(selector).first();
      await target.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
      if (name === "order")
        assert(await target.getByRole("button", { name: "Review and place order" }).isDisabled());
      if (name === "spit") await p.locator(".lp-farm-roast.is-ready").waitFor();
      await target.evaluate(async (el) => {
        await Promise.all(
          [...el.querySelectorAll(".lp-farm-stall img,.lp-farm-vessel[aria-current] img")].map(
            (img) => img.decode(),
          ),
        );
      });
      await p.waitForTimeout(100);
      const issues = await target.evaluate((el) => {
        const issues = [],
          r = el.getBoundingClientRect(),
          h = document.querySelector(".lp-farm-header").getBoundingClientRect();
        if (r.top < h.bottom - 2) issues.push("heading under header " + r.top + " < " + h.bottom);
        if (document.documentElement.scrollWidth > innerWidth + 1) issues.push("overflow");
        for (const node of el.querySelectorAll(
          ".lp-farm-stall .lp-farm-well, .lp-farm-vessel[aria-current] .lp-farm-well",
        )) {
          const well = node.getBoundingClientRect(),
            img = node.querySelector("img"),
            photo = img?.getBoundingClientRect();
          if (
            well.width < 28 ||
            well.height < 25 ||
            !img.naturalWidth ||
            Math.abs(photo.width - well.width) > 1 ||
            Math.abs(photo.height - well.height) > 1
          )
            issues.push("empty or partially filled " + well.width + "x" + well.height);
        }
        for (const a of el.querySelectorAll("button:not(.lp-farm-vessel),a")) {
          const b = a.getBoundingClientRect();
          if (b.width < 43.9 || b.height < 43.9 || b.right > innerWidth + 1 || b.left < -1)
            issues.push(
              a.textContent.trim().slice(0, 20) +
                " bounds " +
                [b.left, b.width, b.height].join(","),
            );
          if (a.disabled && a.textContent.includes("Review and place order")) continue;
          if (
            b.bottom <= innerHeight &&
            b.top > h.bottom &&
            !a.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
          )
            issues.push("covered " + a.textContent.trim().slice(0, 24));
          if (
            a.classList.contains("lp-farm-add") &&
            innerHeight >= 568 &&
            b.bottom > innerHeight + 1
          )
            issues.push("add below viewport " + b.bottom);
        }
        return issues;
      });
      if (width === 1440 && ["fresh", "cooked", "vegetables", "featured", "spit"].includes(name)) {
        const active = await p.locator(".lp-farm-nav [aria-current]").allTextContents();
        assert.deepEqual(active, [
          {
            featured: "Market",
            fresh: "Fresh cuts",
            cooked: "Cooked cuts",
            vegetables: "Vegetables",
            spit: "Cooked cuts",
          }[name],
        ]);
      }
      if (issues.length) failures.push({ width, name, issues });
      if ([1440, 390, 320, 768].includes(width))
        await p.screenshot({ path: output + "/" + width + "-" + name + ".png" });
    }
    if ([1440, 390, 768].includes(width)) {
      for (const add of await p.locator(".lp-farm-add").all()) await add.click();
      await p.click(".lp-farm-basket-btn");
      await p.waitForTimeout(180);
      assert.match(await p.innerText(".lp-farm-receipt"), /795.00/);
      assert.match(await p.innerText(".lp-farm-receipt"), /1 kg ·/);
      assert.equal(await p.locator(".lp-farm-receipt .lp-farm-quantity").count(), 3);
      assert.equal(await p.locator(".lp-farm-receipt").getByText("Visit or contact us").count(), 0);
      await p.screenshot({ path: output + "/" + width + "-basket.png" });
    }
    await p.close();
  }
  checks.push("Seven scenes at ten sizes");
  console.log("Layout", JSON.stringify(failures));
  const p = await open(390, 844);
  const rows = p.locator(".lp-farm-counter"),
    fresh = rows.nth(0),
    cooked = rows.nth(1),
    veg = rows.nth(2);
  await p.click(".lp-farm-hero-actions a");
  await p.locator(".lp-farm-stall").first().click();
  const rail = fresh.locator("fieldset");
  const session = await p.context().newCDPSession(p);
  async function swipe(dx, dy) {
    const r = await rail.boundingBox();
    for (let i = 0; i <= 10; i++)
      await session.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: 195 + dx * (i / 10 - 0.5), y: r.y + r.height * 0.5 + (dy * i) / 10 }],
      });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await p.waitForTimeout(150);
  }
  await swipe(-155, 3);
  assert.equal(await fresh.locator("h3").textContent(), "Pork shoulder");
  await swipe(155, -4);
  assert.equal(await fresh.locator("h3").textContent(), "Liempo");
  const before = await p.evaluate(() => scrollY);
  await swipe(5, -110);
  assert((await p.evaluate(() => scrollY)) > before);
  await p.click('[aria-label="Search market"]');
  await p.fill(".lp-farm-search-input", "talong");
  await p.click(".lp-farm-search-link");
  await p.waitForTimeout(400);
  assert.equal(await veg.locator("h3").textContent(), "Eggplant");
  for (const row of [fresh, cooked, veg]) await row.locator(".lp-farm-add").click();
  await p.click(".lp-farm-basket-btn");
  await p.waitForTimeout(200);
  assert.match(await p.innerText(".lp-farm-receipt"), /795.00/);
  assert((await p.locator(".lp-farm-order").boundingBox()).y < 100);
  await p.screenshot({ path: output + "/390-basket.png" });
  await p.click('[aria-label="Add one Liempo"]');
  assert.match(await p.innerText(".lp-farm-receipt"), /1,155.00/);
  await p.click('[aria-label="Remove Liempo"]');
  assert.match(await p.innerText(".lp-farm-receipt"), /435.00/);
  await p.getByRole("button", { name: "Review and place order" }).click();
  await p.getByLabel("First name", { exact: true }).waitFor();
  await p.close();
  checks.push("Mobile swipe, vertical scroll, search, basket, quantity and removal");
  const m = await open(1440, 900, false);
  const directory = m.locator(".lp-farm-featured");
  const pose = () => directory.evaluate((el) => Number(el.style.getPropertyValue("--farm-u")));
  assert.equal(await pose(), 1);
  await directory.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await m.waitForTimeout(1000);
  const midpoint = await pose();
  assert(midpoint > 0.25 && midpoint < 0.75, "Entrance midpoint " + midpoint);
  await m.waitForTimeout(1200);
  assert.equal(await pose(), 0);
  checks.push("Featured opening, one-second midpoint and two-second settle");
  const first = m.locator(".lp-farm-counter").first();
  await first.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await m.waitForTimeout(2150);
  const next = first.locator('[aria-label^="Next"]'),
    prev = first.locator('[aria-label^="Previous"]');
  const start = await first.locator("[aria-current]").boundingBox();
  await next.click();
  await m.waitForTimeout(430);
  const moved = await first.locator('[aria-label^="View Liempo"]').first().boundingBox();
  assert(moved.x < start.x - 10);
  await prev.click();
  await next.click();
  await next.click();
  await m.waitForTimeout(2150);
  assert.equal(await first.locator("h3").textContent(), "Pork ribs");
  const slots = await first
    .locator(".lp-farm-vessel")
    .evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON()).sort((a, b) => a.x - b.x),
    );
  assert(slots.slice(1).every((s, i) => s.x > slots[i].right));
  const roast = m.locator(".lp-farm-roast");
  await roast.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await m.locator(".lp-farm-roast.is-ready").waitFor();
  const angle = async () => Number(await roast.getAttribute("data-angle"));
  await m.waitForTimeout(600);
  const startAngle = await angle();
  await m.waitForTimeout(2000);
  const delta = ((await angle()) - startAngle + 360) % 360;
  console.log("Automatic 2s angle", delta);
  assert(delta > 40 && delta < 75);
  await m.click(".lp-farm-pause");
  const paused = await angle();
  await roast.click();
  await m.waitForTimeout(2200);
  assert(Math.abs((((await angle()) - paused + 360) % 360) - 90) < 1);
  const beforeDrag = await angle(),
    box = await roast.boundingBox();
  await m.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await m.mouse.down();
  await m.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 6 });
  await m.mouse.up();
  assert(Math.abs((((await angle()) - beforeDrag + 360) % 360) - 180) < 2);
  await m.click(".lp-farm-pause");
  await m.click('[aria-label="Search market"]');
  await m.waitForTimeout(220);
  const covered = await angle();
  await m.waitForTimeout(300);
  assert.equal(covered, await angle());
  await m.keyboard.press("Escape");
  await m.emulateMedia({ reducedMotion: "reduce" });
  await m.waitForTimeout(300);
  const stopped = await angle();
  await m.waitForTimeout(300);
  assert.equal(stopped, await angle());
  await m.close();
  checks.push(
    "Interrupted carousel, wrapping, spacing, motor, manual step, drag, dialog and reduced motion",
  );
  const filtered = structuredClone(variant);
  const block = filtered.sections.flatMap((s) => s.components).find((c) => c.type === "CATALOG");
  block.content.categoryBinding = {
    mode: "SELECTED_CATEGORIES",
    categoryIds: [catalog[0].categoryId, catalog[6].categoryId],
  };
  block.appearance.farmProductCrops = [
    { productKey: catalog[7].key, fit: true, x: 50, y: 50, zoom: 100 },
  ];
  const pairs = await open(
    390,
    844,
    true,
    filtered,
    catalog.filter((_, i) => i !== 2),
  );
  assert.equal(await pairs.locator(".lp-farm-counter").count(), 2);
  assert.equal(await pairs.locator(".lp-farm-spit,.lp-farm-pin[href*=kitchen]").count(), 0);
  await pairs
    .locator(".lp-farm-featured")
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await pairs.locator(".lp-farm-stall .lp-farm-bilao img").evaluate((img) => img.decode());
  const fit = await pairs.locator(".lp-farm-stall .lp-farm-bilao .lp-farm-well").evaluate((el) => {
    const a = el.getBoundingClientRect(),
      b = el.querySelector("img").getBoundingClientRect();
    return Math.hypot(b.width / a.width, b.height / a.height);
  });
  assert(Math.abs(fit - 0.97) < 0.01);
  await pairs.emulateMedia({ reducedMotion: "no-preference" });
  const pair = pairs.locator(".lp-farm-counter").first();
  await pair.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await pairs.waitForTimeout(2150);
  for (const direction of ["Next", "Previous"]) {
    const current = await pair.locator("[aria-current]").elementHandle();
    const r = await current.boundingBox();
    await pair.locator('[aria-label^="' + direction + ' product"]').click();
    await pairs.waitForTimeout(250);
    const moved = await current.boundingBox();
    assert(
      (moved.x - r.x) * (direction === "Next" ? -1 : 1) > 10,
      direction + " wrap was reversed",
    );
    await pairs.waitForTimeout(1950);
    assert.equal(await pair.locator(".lp-farm-vessel").count(), 2);
    assert.equal(await pair.locator("[aria-current]").count(), 1);
  }
  await pairs.close();
  checks.push("Bound categories, hidden kitchen, two-item row and circular Fit photo");
  const options = structuredClone(catalog);
  options[1].variants = [
    { variantId: "regular", name: "Regular pack", attributes: [], price: 250, isAvailable: true },
    { variantId: "large", name: "Large pack", attributes: [], price: 390, isAvailable: false },
  ];
  const v = await open(390, 844, true, variant, options);
  await v.click('[aria-label="Search market"]');
  await v.keyboard.press("Escape");
  await v.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Search market",
  );
  await v.click('[aria-label="Search market"]');
  await v.click('[aria-label="Choose options for Liempo"]');
  const dialog = v.locator(".lp-quick-view");
  await dialog.waitFor();
  assert(await dialog.locator(".lp-action").isDisabled());
  assert(await dialog.getByRole("button", { name: /Large pack/ }).isDisabled());
  await dialog.getByRole("button", { name: /Regular pack/ }).click();
  await dialog.locator(".lp-action").click();
  await dialog.waitFor({ state: "hidden" });
  assert.match(await v.innerText(".lp-farm-receipt"), /250.00/);
  await v.close();
  checks.push("Search focus restoration, unavailable options and confirmed variant price");
  const more = Array.from({ length: 35 }, (_, i) => ({
    ...catalog[i % 9],
    key: "PRODUCT:" + String(i).padStart(24, "c"),
    sourceId: String(i).padStart(24, "c"),
    categoryId: String(i % 5).padStart(24, "d"),
    category:
      i % 5 === 0 ? "Mga sariwang produkto mula sa aming sakahan" : "Farm department " + (i % 5),
    name: "Farm product " + (i + 1) + " extra long name to check wrapping on a narrow screen",
    mediaUrls: i % 5 === 0 ? [] : catalog[i % 9].mediaUrls,
  }));
  const wide = {
    _id: "wide",
    ...createLandingPreset(
      "farm-and-market",
      4,
      "SHOP",
      { businessName: "Miss V Farm & Market with a very long merchant name" },
      more,
    ),
  };
  const wb = wide.sections.flatMap((s) => s.components).find((c) => c.type === "CATALOG");
  wb.appearance.farmRotisserie.turnSheetUrl = "/qa-food/0.webp";
  wb.appearance.farmDepartments[4].vessel = "BASKET";
  const w = await open(320, 568, true, wide, more);
  assert.equal(await w.locator(".lp-farm-stall").count(), 5);
  assert.equal(await w.locator(".lp-farm-counter[data-vessel=BASKET]").count(), 2);
  assert.equal(await w.locator(".lp-farm-stall .lp-farm-unavailable-label").count(), 1);
  for (const target of [
    w.locator(".lp-farm-hero"),
    w.locator(".lp-farm-featured"),
    w.locator(".lp-farm-counter").first(),
    w.locator(".lp-farm-spit"),
  ]) {
    await target.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
    const bad = await target.evaluate((el) =>
      [...el.querySelectorAll("a,button:not(.lp-farm-vessel),h2,h3,.lp-farm-product-note")]
        .filter((a) => {
          const b = a.getBoundingClientRect();
          if (a.matches("h2,h3")) {
            // Decorative herb pseudo-elements intentionally extend beyond the text box.
            const range = document.createRange();
            range.selectNodeContents(a);
            return [...range.getClientRects()].some(
              (line) => line.left < -1 || line.right > innerWidth + 1 || line.width > b.width + 2,
            );
          }
          return (
            b.width > 0 &&
            (b.left < -1 || b.right > innerWidth + 1 || a.scrollWidth > a.clientWidth + 2)
          );
        })
        .map((a) => a.className + " " + a.textContent.slice(0, 24)),
    );
    if (bad.length)
      failures.push({ width: 320, name: await target.getAttribute("class"), issues: bad });
    if (await target.getAttribute("data-vessel"))
      await w.screenshot({ path: output + "/long.png" });
  }
  await w.locator(".lp-farm-spit-hint").waitFor({ state: "hidden" });
  assert(await w.locator(".lp-farm-roast").isDisabled());
  assert(await w.locator(".lp-farm-spit a").first().isVisible());
  await w.click('[aria-label="Search market"]');
  await w.fill(".lp-farm-search-input", "Farm product");
  await w.getByRole("button", { name: /Show more results/ }).click();
  assert.equal(await w.locator(".lp-farm-search-row").count(), 35);
  await w.close();
  checks.push(
    "Five categories, repeated basket, missing photo, invalid turn sheet, long labels and 35 search results",
  );
  const menuDoc = structuredClone(variant);
  const menuBlock = menuDoc.sections.flatMap((s) => s.components).find((c) => c.type === "CATALOG");
  menuBlock.type = "MENU";
  menuBlock.content.menuItemIds = [];
  delete menuBlock.content.catalogItemRefs;
  const dish = { ...catalog[4], sourceType: "MENU_ITEM", key: "MENU_ITEM:" + catalog[4].sourceId };
  const mp = await open(390, 844, true, menuDoc, [dish, catalog[0]]);
  assert.equal(await mp.locator(".lp-farm-counter").count(), 1);
  assert.equal(await mp.locator(".lp-farm-counter").getAttribute("data-vessel"), "CHAFING_DISH");
  assert.equal(await mp.locator(".lp-farm-round[aria-label^=Next]").count(), 0);
  await mp.click(".lp-farm-stall");
  await mp.locator(".lp-farm-roast.is-ready").waitFor();
  await mp.locator(".lp-farm-spit a").first().click();
  await mp.click(".lp-farm-add");
  assert.match(await mp.innerText(".lp-farm-receipt"), /350.00/);
  await mp.close();
  checks.push("Single-category MENU binding, kitchen link, no pager and menu-item receipt");
  const crops = structuredClone(variant);
  const cg = crops.sections.flatMap((s) => s.components).find((c) => c.type === "CATALOG");
  cg.appearance.farmProductCrops = catalog.map((item) => ({
    productKey: item.key,
    fit: true,
    x: 50,
    y: 50,
    zoom: 100,
  }));
  const cgItems = catalog.map((item, i) => ({
    ...item,
    mediaUrls: [
      i === 4
        ? "/landing-assets/web/farm-and-market/valley-phone.webp"
        : "/landing-assets/web/farm-and-market/valley.webp",
    ],
  }));
  const cp = await open(1440, 900, true, crops, cgItems);
  await cp
    .locator(".lp-farm-featured")
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await cp
    .locator(".lp-farm-stall img")
    .evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
  await cp.waitForTimeout(180);
  const dimensions = await cp.locator(".lp-farm-stall .lp-farm-well").evaluateAll((wells) =>
    wells.map((well) => {
      // Measure in the frame's own coordinate space. The directory tilts
      // the board and tray, changing both axes of the screen bounding box.
      const image = well.querySelector("img");
      const size = (node) => ({
        width: parseFloat(getComputedStyle(node).width),
        height: parseFloat(getComputedStyle(node).height),
      });
      const rect = size(image),
        outer = size(well);
      return {
        x: rect.width / outer.width,
        y: rect.height / outer.height,
        ratio: rect.width / rect.height,
        source: image.naturalWidth / image.naturalHeight,
      };
    }),
  );
  console.log("Crop dimensions", dimensions);
  assert.equal(dimensions.length, 3);
  assert(dimensions.every((d) => Math.abs(d.ratio - d.source) < 0.025));
  assert(Math.abs(dimensions[0].x - 0.92) < 0.01 && Math.abs(dimensions[1].y - 0.92) < 0.01);
  assert(Math.abs(Math.hypot(dimensions[2].x, dimensions[2].y) - 0.97) < 0.01);
  await cp.close();
  checks.push("Full wide and portrait images retain aspect ratio and fit all three materials");
  const offlineArt = await open(390, 844, true, variant, catalog, true);
  await offlineArt.locator(".lp-farm-hero-art-failed").waitFor();
  const shortcuts = offlineArt.locator(".lp-farm-pin-fallback-row a");
  assert.equal(await shortcuts.count(), 3);
  await shortcuts.first().click();
  const backup = offlineArt.locator(".lp-farm-vessel[aria-current] .lp-farm-frame-fallback");
  await backup.waitFor();
  assert.equal(await backup.locator(".lp-farm-fallback-photo").textContent(), "Liempo");
  assert.equal(
    await backup.locator("img").evaluate((img) => getComputedStyle(img).objectFit),
    "contain",
  );
  const motor = offlineArt.locator(".lp-farm-roast");
  await motor.evaluate((el) => el.scrollIntoView({ behavior: "instant", block: "center" }));
  await offlineArt.locator(".lp-farm-roast.is-ready").waitFor();
  const chain = offlineArt.locator('[data-chain="front"]').first();
  const oldChain = await chain.getAttribute("stroke-dashoffset");
  await motor.click();
  assert.equal(Number(await motor.getAttribute("data-angle")), 90);
  assert.notEqual(await chain.getAttribute("stroke-dashoffset"), oldChain);
  assert.equal(await offlineArt.locator("[data-sprocket]").count(), 3);
  assert(
    await offlineArt.locator(".lp-farm-roast canvas").evaluate((c) => {
      const ctx = c.getContext("2d");
      return [180, 480, 765].every(
        (x) =>
          ctx.getImageData(x - 50, 205, 100, 70).data.filter((v, i) => i % 4 === 3 && v > 100)
            .length > 1700,
      );
    }),
  );
  await offlineArt.close();
  const clash = structuredClone(variant);
  const pins = clash.sections.flatMap((s) => s.components).find((c) => c.type === "HERO")
    .content.mapPins;
  pins[0].mobileX = pins[1].mobileX;
  pins[0].mobileY = pins[1].mobileY;
  const reflow = await open(390, 844, true, clash);
  assert.equal(await reflow.locator(".lp-farm-pin-fallback-row a:visible").count(), 3);
  await reflow.setViewportSize({ width: 1440, height: 900 });
  await reflow.locator(".lp-farm-pin-fallback-row").waitFor({ state: "detached" });
  assert.equal(await reflow.locator(".lp-farm-valley a:visible").count(), 3);
  await reflow.close();
  checks.push(
    "Failed map and board images, Canvas fallback, chain, all three roasts, pin collision and resize",
  );
  console.log(checks);
  assert.deepEqual(failures, []);
  await writeFile(
    output + "/verification.json",
    JSON.stringify(
      {
        sizes,
        checks,
        failures,
        dimensions,
        midpoint,
        autoDegrees: delta,
        manualDegrees: (beforeDrag - paused + 360) % 360,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
