import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { defaultLandingSections } from "../../farm-management-backend/dist/services/landing-page-template.js";
import {
  installQaRoutes,
  makeQaState,
  qaResponse,
  qaTemplateIds,
} from "./landing-mobile-qa-fixtures.mjs";

const output = process.argv.includes("--local")
  ? "test-results/landing-motion"
  : fileURLToPath(
      new URL("../../design/landing-motion-coverage-2026-11-14/evidence/", import.meta.url),
    );
await mkdir(output, { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ channel: "chrome" });
const media = {
  url: "/landing-assets/web/everyday-boutique/boutique-red-960.webp",
  alt: "Fixture product",
  focalPoint: { x: 0.5, y: 0.5 },
  aspectRatio: "SQUARE",
};
const menuId = "507f1f77bcf86cd799439141";
const menuItems = [
  {
    _id: menuId,
    name: "Fixture lunch",
    category: "Meals",
    mediaUrls: [media.url],
    sellingPricePerServing: "80",
    isAvailable: true,
    showOnLandingPage: true,
  },
];
const scopeSettings = { preset: "REVEAL", intensity: "SUBTLE", durationMs: 1600, mobile: "SUBTLE" };
const result = { capturedAt: new Date().toISOString(), browser: browser.version(), cases: [] };
const observedTypes = new Set();

async function watch(page) {
  await page.addInitScript(() => {
    window.motionEvidence = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (!this.dataset?.lpMotion) return animation;
      const block = this.closest("[data-block-id]");
      const section = this.closest("[data-lp-motion-section]");
      window.motionEvidence.push({
        role: this.dataset.lpMotion,
        part: this.dataset.lpMotionKey ?? this.className,
        section: section?.id,
        block: block?.dataset.blockId,
        type: block?.dataset.lpBlockType,
        duration: animation.effect.getTiming().duration,
        delay: animation.effect.getTiming().delay,
        position: scrollY,
      });
      return animation;
    };
  });
}

function populate(state, template) {
  const { variant } = state;
  if (template === "legacy") {
    variant.schemaVersion = 1;
    delete variant.template;
    delete variant.goal;
    variant.sections = defaultLandingSections(
      { businessName: "Legacy motion fixture" },
      state.catalog,
    );
    return;
  }
  for (const block of variant.sections.flatMap((section) => section.components)) {
    if (block.type === "FAQ") {
      block.content.items.push({
        id: "fixture-faq",
        question: "When is pickup?",
        answer: "After confirmation.",
      });
    }
    if (block.type === "TESTIMONIALS") {
      block.content.entries = [
        {
          id: "fixture-testimonial",
          quote: "A sample testimonial",
          author: "Fixture author",
          thumbnail: media,
          enabled: true,
        },
      ];
    }
  }
  if (template === "bold-market") {
    variant.sections.push({
      id: "fixture-extras",
      name: "More information",
      enabled: true,
      backgroundColor: "",
      textColor: "",
      contentWidth: "WIDE",
      padding: "MEDIUM",
      gap: "MEDIUM",
      maxHeight: 740,
      motion: { ...scopeSettings, playback: "SCROLL" },
      components: [
        {
          id: "fixture-text",
          type: "TEXT",
          enabled: true,
          width: "FULL",
          content: {
            heading: "About the store",
            body: "Fixture body ".repeat(45),
            alignment: "LEFT",
          },
        },
        {
          id: "fixture-menu",
          type: "MENU",
          enabled: true,
          width: "FULL",
          content: {
            heading: "Today's menu",
            body: "Available for pickup",
            menuItemIds: [menuId],
            columns: 2,
            displayMode: "VERTICAL",
          },
        },
        {
          id: "fixture-gallery",
          type: "GALLERY",
          enabled: true,
          width: "FULL",
          motion: { ...scopeSettings, preset: "IMAGE_REVEAL", playback: "SCROLL" },
          content: {
            heading: "Store gallery",
            mediaUrls: [],
            media: [media, media, media],
            columns: 2,
          },
        },
      ],
    });
  }
}

try {
  for (const template of [...qaTemplateIds, "legacy"]) {
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [768, 1024],
      [1440, 900],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "no-preference",
      });
      try {
        // This suite verifies the generic motion contract; Boutique revision 5 has
        // line masks and cabinets covered by verify-boutique-motion.mjs.
        // The custom Farm clock is covered by verify-farm-market.mjs.
        const state = makeQaState(
          template === "legacy" ? "bold-market" : template,
          template === "everyday-boutique"
            ? { revision: 4 }
            : template === "farm-and-market"
              ? { revision: 3 }
              : {},
        );
        populate(state, template);
        await installQaRoutes(context, state, origin);
        await context.route("**/api/public/landing-pages/" + state.slug, (route) =>
          route.fulfill({ json: { ...qaResponse(state), menuItems } }),
        );
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await watch(page);
        await page.goto(`${origin}/site/${state.slug}`, { waitUntil: "domcontentloaded" });
        const hero = page.locator("[data-lp-block-type=HERO]").first();
        await hero.waitFor();
        await page.waitForFunction(
          () => document.querySelector("[data-lp-block-type=HERO] h1")?.getAnimations().length > 0,
        );
        const samples = await hero.locator("h1").evaluate((heading) => {
          const animation = heading.getAnimations()[0];
          const { delay, duration } = animation.effect.getTiming();
          animation.pause();
          const frames = [0, 0.25, 0.5, 0.75, 0.99].map((progress) => {
            animation.currentTime = delay + duration * progress;
            return parseFloat(getComputedStyle(heading).translate.split(" ")[1]);
          });
          animation.play();
          return { duration, delay, frames };
        });
        assert.ok(samples.duration >= 1000 && samples.duration <= 2000);
        assert.ok(samples.frames[2] - samples.frames[3] >= 2, JSON.stringify(samples));
        await page.waitForFunction(() =>
          window.motionEvidence.some((entry) => entry.type === "HERO" && entry.role === "copy"),
        );
        const roles = await page.evaluate(() => [
          ...new Set(
            window.motionEvidence
              .filter((entry) => entry.type === "HERO")
              .map((entry) => entry.role),
          ),
        ]);
        assert.ok(roles.includes("heading") && roles.includes("copy"), `${template}: ${roles}`);
        if (template === "everyday-boutique" && (width === 390 || width === 1440)) {
          await page.screenshot({
            path: `${output}/boutique-${width}-entrance.png`,
            timeout: 10000,
          });
        }
        // Visit each section and deeply stacked cards using the normal scroll roots.
        const blocks = await page.locator("[data-lp-block-type]").evaluateAll((elements) =>
          elements
            .filter((element) => element.getBoundingClientRect().height > 0)
            .map((element) => ({
              id: element.dataset.blockId,
              type: element.dataset.lpBlockType,
            })),
        );
        for (const { id } of blocks) {
          await page
            .locator(`[data-block-id="${id}"]`)
            .evaluate((node) => node.scrollIntoView({ block: "start", behavior: "instant" }));
          await page.waitForFunction(
            (blockId) => window.motionEvidence.some((entry) => entry.block === blockId),
            id,
            { timeout: 4000 },
          );
        }
        let scrollSamples;
        if (template === "bold-market") {
          const bounded = page.locator("#fixture-extras");
          const gallery = bounded.locator("[data-lp-block-type=GALLERY]");
          await gallery.scrollIntoViewIfNeeded();
          const target = gallery.locator("img[data-lp-motion=media]").first();
          await page.waitForFunction(
            () => {
              const image =
                document.querySelector("#fixture-gallery img") ??
                document.querySelector("[data-block-id=fixture-gallery] img");
              return image?.getAnimations().some((animation) => animation.playState === "paused");
            },
            undefined,
            { timeout: 5000 },
          );
          scrollSamples = await target.evaluate(async (image) => {
            const section = image.closest("#fixture-extras");
            const bounds = image.getBoundingClientRect();
            const top =
              bounds.top -
              section.getBoundingClientRect().top -
              section.clientTop +
              section.scrollTop;
            const start = Math.max(0, top - 0.9 * section.clientHeight);
            const end = Math.min(
              section.scrollHeight - section.clientHeight,
              top -
                0.9 * section.clientHeight +
                Math.max(0.6 * section.clientHeight, 0.85 * bounds.height),
            );
            const css = () => getComputedStyle(image).clipPath;
            const wait = () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const values = [];
            for (const progress of [0.65, 0.35, 0.65]) {
              section.scrollTop = start + (end - start) * progress;
              await wait();
              values.push(css());
            }
            return values;
          });
          assert.notEqual(scrollSamples[0], scrollSamples[1], JSON.stringify(scrollSamples));
          assert.equal(scrollSamples[0], scrollSamples[2]);
        }
        const report = await page.evaluate(() => window.motionEvidence);
        for (const entry of report) if (entry.type) observedTypes.add(entry.type);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        assert.ok(overflow <= 1, `${template} at ${width}: horizontal overflow ${overflow}`);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.waitForFunction(
          () =>
            !Array.from(document.querySelectorAll("[data-lp-motion]")).some(
              (target) => target.getAnimations().length,
            ),
        );
        assert.deepEqual(errors, []);
        result.cases.push({
          template,
          width,
          height,
          samples,
          heroRoles: roles,
          scrollSamples,
          coverage: blocks,
          animatedTargets: report,
        });
        console.log(
          `PASS ${template} at ${width}px (${blocks.length} blocks; heading ${samples.duration} ms)`,
        );
      } finally {
        await context.close();
      }
    }
  }
  assert.equal(observedTypes.size, 14, [...observedTypes].sort().join(", "));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const state = makeQaState("farm-and-market", { revision: 3 });
    // Public fixtures exercise Load more with 30 items. Drafts accept 24 explicit references.
    for (const block of state.variant.sections.flatMap((section) => section.components)) {
      if (block.type === "CATALOG")
        block.content.catalogItemRefs = block.content.catalogItemRefs.slice(0, 24);
    }
    const page = await context.newPage();
    await installQaRoutes(context, state, origin);
    await watch(page);
    await page.goto(origin);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const iframe = document.createElement("iframe");
          iframe.id = "motion-preview";
          iframe.style.cssText =
            "position:fixed;inset:0;z-index:10000;width:390px;height:844px;border:0";
          const ready = (event) => {
            if (event.source !== iframe.contentWindow || event.data?.type !== "LP_READY") return;
            window.removeEventListener("message", ready);
            resolve();
          };
          window.addEventListener("message", ready);
          iframe.src = "/landing-preview?nonce=motion-test";
          document.body.append(iframe);
        }),
    );
    const frame = page.frameLocator("#motion-preview");
    const doc = { draft: state.variant, catalogItems: state.catalog, menuItems: [], mode: "EDIT" };
    const send = (payload) =>
      page.evaluate(
        (documentPayload) =>
          document
            .querySelector("#motion-preview")
            .contentWindow.postMessage(
              { type: "LP_DOCUMENT", nonce: "motion-test", payload: documentPayload },
              location.origin,
            ),
        payload,
      );
    const heading = frame.locator("[data-lp-block-type=HERO] h1");
    await send(doc);
    await heading.waitFor();
    const history = () =>
      heading.evaluate(
        (node) =>
          node.ownerDocument.defaultView.motionEvidence.filter(
            (entry) => entry.type === "HERO" && entry.role === "heading",
          ).length,
      );
    assert.equal(await history(), 0);
    await send({ ...doc, mode: "PREVIEW" });
    const playwrightFrame = page.frames().find((item) => item.url().includes("nonce=motion-test"));
    await playwrightFrame.waitForFunction(() =>
      window.motionEvidence.some((entry) => entry.role === "heading" && entry.type === "HERO"),
    );
    assert.equal(await history(), 1);
    await send({ ...doc, mode: "PREVIEW", motionReplay: 1 });
    await playwrightFrame.waitForFunction(
      () =>
        window.motionEvidence.filter((entry) => entry.role === "heading" && entry.type === "HERO")
          .length === 2,
    );
    await send({ ...doc, mode: "PREVIEW", motionOff: true, motionReplay: 2 });
    await playwrightFrame.waitForFunction(
      () => !document.querySelector("[data-lp-block-type=HERO] h1")?.getAnimations().length,
    );
    assert.equal(await history(), 2);
    result.preview = { edit: "static", preview: "animated", replay: true, motionOff: true };
    console.log("PASS mobile iframe editing, preview replay, and motion off");
  } finally {
    await context.close();
  }
} finally {
  await writeFile(`${output}/browser-motion.json`, JSON.stringify(result, null, 2) + "\n");
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
