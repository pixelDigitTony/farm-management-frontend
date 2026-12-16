import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { landingTemplates } from "../../farm-management-backend/dist/services/landing-presets.js";
import { makeQaState, qaResponse } from "./landing-mobile-qa-fixtures.mjs";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const methods = ["GCASH", "PAYMAYA", "BANK_TRANSFER"];
const policy = {
  requirePaymentProof: true,
  requireCustomerEmail: true,
  revision: 1,
  methods: methods.map((method) => ({
    method,
    accountName: "Fixture Store",
    accountNumber: "000123",
    bankName: method === "BANK_TRANSFER" ? "Fixture Bank" : "",
    branch: "",
    instructions: "",
  })),
};
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZE8AAAAASUVORK5CYII=",
  "base64",
);
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [template, width, method] of [
    ["farm-and-market", 1440, "GCASH"],
    ["farm-and-market", 390, "GCASH"],
    ["everyday-boutique", 390, "PAYMAYA"],
    ["bold-market", 360, "BANK_TRANSFER"],
    ["editorial-studio", 390, "GCASH"],
    ["architectural-escape", 390, "PAYMAYA"],
    ["legacy", 390, "BANK_TRANSFER"],
  ]) {
    const state = makeQaState(template === "legacy" ? "everyday-boutique" : template, {
      goal: "SHOP",
    });
    if (template === "legacy") state.variant.schemaVersion = 1;
    if (template === "architectural-escape") {
      // This template is inquiry-first. Add a catalog just as a store would when
      // creating an order-enabled variant.
      const catalog = makeQaState("bold-market").variant.sections.find((section) =>
        section.components.some((block) => block.type === "CATALOG"),
      );
      state.variant.sections.push(catalog);
      state.variant.commerce.orderingEnabled = true;
    }
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const orders = [];
    let uploads = 0;
    await context.route("**/api/**", (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path.endsWith(state.slug))
        return route.fulfill({ json: { ...qaResponse(state), checkoutPolicy: policy } });
      if (path.endsWith("/checkout/prepare")) {
        const { expectedTotal } = req.postDataJSON();
        return route.fulfill({
          json: { policy, total: expectedTotal.toFixed(2), capability: "fixture" },
        });
      }
      if (path.endsWith("/payment-proofs")) {
        uploads += 1;
        assert.equal(req.headers()["x-payment-method"], method);
        if (uploads === 1)
          return route.fulfill({ status: 503, json: { message: "Fixture upload interruption" } });
        return route.fulfill({ status: 201, json: { proofId: "fixture-proof" } });
      }
      if (path.endsWith("/orders")) {
        orders.push(req.postDataJSON());
        if (orders.length === 1)
          return route.fulfill({ status: 503, json: { message: "Fixture lost response" } });
        return route.fulfill({
          status: 200,
          json: {
            orderNumber: "FIXTURE-1",
            status: "PENDING",
            total: orders[0].expectedTotal,
            proofSubmitted: true,
          },
        });
      }
      if (path.includes("/images/"))
        return route.fulfill({ contentType: "image/png", body: pixel });
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`${origin}/site/${state.slug}`);
    if (template === "farm-and-market") await page.locator(".lp-farm-add").first().click();
    else await page.getByRole("button", { name: "Add to cart", exact: true }).first().click();
    const inline = page.getByRole("button", { name: "Review and place order", exact: true });
    const checkout = page.getByRole("button", { name: "Continue to checkout", exact: true });
    if (
      (width >= 768 || template === "farm-and-market") &&
      (await inline.isVisible()) &&
      !(await checkout.isVisible())
    )
      await inline.click();
    else {
      if (!(await checkout.isVisible())) {
        await page.locator(".lp-public-cart-bar:visible button").first().click();
      }
      await checkout.click();
    }
    await page.getByLabel("First name", { exact: true }).fill("María José");
    await page.getByLabel("Mobile number", { exact: true }).fill("09171234567");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    assert.equal(
      await page
        .getByLabel("Last name", { exact: true })
        .evaluate((input) => input.validity.valueMissing),
      true,
    );
    assert.equal(orders.length, 0);
    await page.getByLabel("Last name", { exact: true }).fill("Reyes");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    assert.equal(
      await page
        .getByLabel("Email (required)", { exact: true })
        .evaluate((input) => input.validity.valueMissing),
      true,
    );
    assert.equal(orders.length, 0);
    await page.getByLabel("Email (required)", { exact: true }).fill("buyer@example.test");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    const heading = page.getByRole("heading", { name: "Payment details" });
    await heading.waitFor();
    assert.equal(await heading.evaluate((element) => element === document.activeElement), true);
    await page.getByLabel("Payment method", { exact: true }).selectOption(method);
    await page.getByRole("button", { name: "Use customer name" }).click();
    await page.getByLabel("Transaction/reference number").fill("000234");
    await page.getByLabel("Amount paid (PHP)").fill("125");
    await page.getByLabel(/Payment date and time/).fill("2026-11-13T12:30");
    if (method === "BANK_TRANSFER")
      await page.getByLabel("Sending bank", { exact: true }).fill("Fixture Bank");
    assert.equal(await page.getByRole("button", { name: "Place order" }).isDisabled(), true);
    await page.getByLabel("Payment screenshot (required)").setInputFiles({
      name: "receipt.png",
      mimeType: "image/png",
      buffer: pixel,
    });
    await page.getByText("Fixture upload interruption").waitFor();
    assert.equal(orders.length, 0);
    await page.getByRole("button", { name: "Retry upload" }).click();
    await page.getByText("Screenshot uploaded.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Back to customer details" }).click();
    assert.equal(await page.getByLabel("First name", { exact: true }).inputValue(), "María José");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await page.getByText("Screenshot uploaded.", { exact: true }).waitFor();
    const fits = await page
      .locator("form.lp-checkout-form:visible")
      .evaluate(
        (form) =>
          form.scrollWidth <= form.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
      );
    assert.equal(fits, true, `Checkout overflow in ${template} at ${width}px`);
    await page.getByRole("button", { name: "Place order" }).click();
    await page.getByRole("button", { name: "Retry order submission" }).click();
    await page.getByText(/Your store will review your order and payment proof/).waitFor();
    assert.deepEqual(orders[0], orders[1]);
    assert.equal(orders[1].paymentMethod, method);
    assert.equal(orders[1].customer.lastName, "Reyes");
    assert.equal(orders[1].customer.email, "buyer@example.test");
    assert.equal(orders[1].paymentSubmission.reference, "000234");
    await context.close();
    console.log(`PASS ${template} at ${width}px (${method})`);
  }

  const state = makeQaState(landingTemplates[0].id, { goal: "SHOP" });
  for (const section of state.variant.sections) {
    for (const block of section.components) {
      if (block.type === "CATALOG")
        block.content.catalogItemRefs = block.content.catalogItemRefs.slice(0, 24);
    }
  }
  const page = await browser.newPage();
  let checkoutRequests = 0;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (/checkout\/prepare|payment-proofs|\/orders$/.test(path)) checkoutRequests += 1;
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto(origin);
  const frameId = await page.evaluate(
    (payload) =>
      new Promise((resolve) => {
        const frame = document.createElement("iframe");
        frame.id = "test-preview";
        frame.width = "390";
        frame.height = "844";
        frame.style.cssText = "position:fixed;inset:0;z-index:10000;border:0;max-height:100vh";
        const nonce = "checkout-fixture";
        const onReady = (event) => {
          if (event.source !== frame.contentWindow || event.data?.type !== "LP_READY") return;
          frame.contentWindow.postMessage({ type: "LP_DOCUMENT", nonce, payload }, location.origin);
          window.removeEventListener("message", onReady);
          resolve(frame.id);
        };
        window.addEventListener("message", onReady);
        frame.src = `/landing-preview?nonce=${nonce}`;
        document.body.append(frame);
      }),
    {
      draft: state.variant,
      catalogItems: state.catalog,
      menuItems: [],
      mode: "PREVIEW",
      checkoutPolicy: { requirePaymentProof: true, requireCustomerEmail: true, methods },
    },
  );
  const frame = page.frameLocator(`#${frameId}`);
  await frame.getByRole("button", { name: "Add to cart", exact: true }).first().click();
  if (!(await frame.getByRole("dialog").isVisible())) {
    await frame.getByRole("button", { name: /^Open cart/ }).click();
  }
  await frame.getByRole("button", { name: "Preview checkout" }).click();
  await frame.getByLabel("First name", { exact: true }).fill("Sample");
  await frame.getByLabel("Last name", { exact: true }).fill("Customer");
  await frame.getByLabel("Mobile number", { exact: true }).fill("09171234567");
  await frame.getByLabel("Email (required)", { exact: true }).fill("preview@example.test");
  await frame.getByRole("button", { name: "Continue to payment" }).click();
  await frame.getByLabel("Payment method", { exact: true }).selectOption("GCASH");
  await frame.getByRole("button", { name: "Use customer name" }).click();
  await frame.getByLabel("Transaction/reference number").fill("001");
  await frame.getByLabel("Amount paid (PHP)").fill("125");
  await frame.getByLabel(/Payment date and time/).fill("2026-11-13T12:30");
  await frame.getByRole("button", { name: "Attach sample screenshot" }).click();
  await frame.getByRole("button", { name: "Finish simulation" }).click();
  await frame.getByText("Checkout simulation complete.").waitFor();
  assert.equal(checkoutRequests, 0);
  console.log("PASS builder preview simulation");

  const merchant = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await merchant.addInitScript(() => localStorage.setItem("miss-v-token", "fixture"));
  let settings = {
    requirePaymentProof: false,
    requireCustomerEmail: false,
    methods: [],
    revision: 0,
  };
  let imageReads = 0;
  const fixtureOrder = {
    _id: "fixture-order",
    orderNumber: "WEB-FIXTURE",
    customer: { name: "María José Reyes", phone: "09171234567" },
    status: "PENDING",
    fulfillmentMethod: "PICKUP",
    paymentMethod: "GCASH",
    items: [],
    total: "125.00",
    createdAt: "2026-11-13T04:00:00Z",
    statusHistory: [],
    paymentSubmission: {
      state: "SUBMITTED_UNVERIFIED",
      senderName: "María José Reyes",
      amount: "124.00",
      reference: "000234",
      paidAt: "2026-11-13T04:30:00Z",
      timeZone: "Asia/Manila",
    },
  };
  await merchant.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me"))
      return route.fulfill({
        json: {
          owner: {
            id: "fixture",
            name: "Owner",
            emailVerified: true,
            isApproved: true,
            isHighestRole: true,
            role: 0,
            status: "ACTIVE",
            businessName: "Fixture Store",
          },
        },
      });
    if (path.endsWith("/checkout-settings")) {
      if (request.method() === "PATCH") {
        const { expectedRevision, ...draft } = request.postDataJSON();
        assert.equal(expectedRevision, settings.revision);
        settings = { ...draft, revision: expectedRevision + 1 };
      }
      return route.fulfill({ json: settings });
    }
    if (path.endsWith("/payment-proof")) {
      assert.equal(request.headers().authorization, "Bearer fixture");
      imageReads += 1;
      return route.fulfill({ contentType: "image/png", body: pixel });
    }
    if (path.endsWith("/orders"))
      return route.fulfill({ json: { pendingCount: 1, items: [fixtureOrder] } });
    return route.fulfill({ status: 404, json: {} });
  });
  await merchant.goto(`${origin}/orders?checkoutSettings=1`);
  const settingsDialog = merchant.getByRole("dialog", { name: "Checkout settings" });
  await settingsDialog.getByLabel("Require customer email before ordering").check();
  await settingsDialog.getByRole("button", { name: "Save checkout settings" }).click();
  await settingsDialog.waitFor({ state: "hidden" });
  assert.equal(settings.requireCustomerEmail, true);
  assert.equal(settings.requirePaymentProof, false);
  await merchant.getByRole("button", { name: "Checkout settings", exact: true }).click();
  await settingsDialog
    .getByLabel("Require payment details and screenshot before order submission")
    .check();
  await settingsDialog.getByRole("button", { name: "Save checkout settings" }).click();
  await settingsDialog.getByText("Enable at least one payment method.").waitFor();
  const gcash = settingsDialog.getByRole("group", { name: "GCash", exact: true });
  await gcash.getByLabel("Enable GCash").check();
  await gcash.getByLabel("Account name", { exact: true }).fill("Fixture Store");
  await gcash.getByLabel("Receiving mobile or account number").fill("000123");
  await settingsDialog.getByRole("button", { name: "Save checkout settings" }).click();
  await settingsDialog.waitFor({ state: "hidden" });
  assert.equal(settings.requirePaymentProof, true);
  assert.equal(settings.methods.find((item) => item.method === "GCASH").accountNumber, "000123");
  await merchant.getByRole("button", { name: "View order" }).click();
  await merchant.getByText("The reported payment differs from the order total.").waitFor();
  assert.equal(imageReads, 0);
  await merchant.getByRole("button", { name: "View screenshot" }).click();
  await merchant.getByRole("img", { name: "Payment screenshot for order WEB-FIXTURE" }).waitFor();
  await merchant.getByRole("button", { name: "Zoom screenshot" }).click();
  assert.equal(imageReads, 1);
  console.log("PASS Customer Orders settings and proof viewer");
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
