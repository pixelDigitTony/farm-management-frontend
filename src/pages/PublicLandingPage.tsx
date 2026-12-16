import { Icon } from "@iconify/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { ApiError, api } from "@/api/client";
import { CatalogDiscountPrice, LiveDiscountCountdown } from "@/components/CatalogDiscountPrice";
import { StorefrontBlock } from "@/components/landing-page/blocks/StorefrontBlocks";
import {
  CheckoutDetails,
  checkoutName,
  emptyCustomer,
} from "@/components/landing-page/CheckoutDetails";
import {
  CheckoutPayment,
  emptyPayment,
  type PaymentFields,
  paymentImageTypes,
  paymentTimeZone,
} from "@/components/landing-page/CheckoutPayment";
import {
  contrastingButtonText,
  LandingPageRenderer,
} from "@/components/landing-page/LandingPageRenderer";
import { MyDayDialog } from "@/components/landing-page/MyDayDialog";
import { LandingDialogContent } from "@/components/landing-page/motion/LandingDialogContent";
import {
  LandingMotionProvider,
  MotionBlock,
  MotionSection,
} from "@/components/landing-page/motion/LandingMotion";
import { StoredImage } from "@/components/StoredImage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PageSkeleton } from "@/components/ui/skeleton";
import { useLandingAnalytics } from "@/hooks/useLandingAnalytics";
import { effectivePrice, useCatalogPricingClock } from "@/lib/catalog-discounts";
import { type CartAddResult, getCartAddResult } from "@/lib/landing-page/cart-add";
import {
  landingThemeStyle,
  PUBLIC_CART_BAR_CLASS,
  STOREFRONT_PORTAL_CLASS,
} from "@/lib/landing-page/theme";
import type { PublicMyDay } from "@/lib/my-day";
import { formatPeso } from "@/lib/utils";
import type {
  LandingCatalogItem,
  LandingCatalogVariant,
  LandingMenuItem,
  LandingPageCommerceSettings,
  LandingPageSection,
  LandingPageTheme,
  TemplateId,
} from "@/types/landing-page";
import { defaultLandingPageCommerceSettings, normalizeLandingSections } from "@/types/landing-page";

import {
  type CheckoutPolicy,
  defaultCheckoutPolicy,
  type PreparedCheckout,
} from "@/types/order-checkout";

type PublicLandingPage = {
  checkoutPolicy?: CheckoutPolicy;
  myDay?: PublicMyDay | null;
  myDayFrequency?: { timezone: string; localDate: string };
  analyticsEnabled?: boolean;
  pageId?: string;
  businessId?: string;
  nextTransitionAt?: string | null;
  serverTime?: string;
  publicAccessEndsAt?: string | null;
  slug: string;
  siteTitle: string;
  seoDescription: string;
  publishedAt: string;
  variant: {
    schemaVersion?: 1 | 2;
    template?: { id: TemplateId; revision: number };
    goal?: "SHOP" | "CATALOG" | "INQUIRY";
    theme: LandingPageTheme;
    commerce?: Partial<LandingPageCommerceSettings>;
    sections?: LandingPageSection[];
    components?: LandingPageSection["components"];
  };
  menuItems: LandingMenuItem[];
  catalogItems: LandingCatalogItem[];
};

type CartLine = {
  key: string;
  sourceType: "MENU_ITEM" | "PRODUCT";
  sourceId: string;
  variantId: string | null;
  name: string;
  variantName: string;
  mediaUrl: string;
  unitPrice: number;
  quantity: number;
};

function cartKey(slug: string) {
  return `miss-v-cart:${slug}`;
}

function lineFromItem(
  item: LandingCatalogItem,
  variant?: LandingCatalogVariant,
  now = Date.now(),
): CartLine {
  return {
    key: `${item.key}:${variant?.variantId ?? ""}`,
    sourceType: item.sourceType,
    sourceId: item.sourceId,
    variantId: variant?.variantId ?? null,
    name: item.name,
    variantName: variant?.name ?? "",
    mediaUrl: item.mediaUrls[0] ?? "",
    unitPrice: effectivePrice(variant ?? item, now, item.discount),
    quantity: 1,
  };
}

function restoreStorefrontFocus(opener: HTMLElement | null) {
  const visible = (element: HTMLElement) => {
    if (!element.isConnected || element.matches(":disabled")) return false;
    for (let node: HTMLElement | null = element; node; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      if (node.hidden || style.display === "none" || style.visibility === "hidden") return false;
    }
    return true;
  };
  if (opener && visible(opener)) {
    opener.focus();
    return;
  }
  const alternatives = document.querySelectorAll<HTMLElement>(
    ".lp-storefront [aria-label^='Open cart'], .lp-storefront [data-lp-search], .lp-storefront a[href], .lp-storefront button",
  );
  Array.from(alternatives).find(visible)?.focus();
}

export function PublicLandingPage({ slug: hostnameSlug }: { slug?: string }) {
  const { slug: routeSlug = "" } = useParams();
  const slug = hostnameSlug ?? routeSlug;
  return <LandingStorefront key={slug} slug={slug} />;
}

function LandingStorefront({ slug }: { slug: string }) {
  const [accessExpired, setAccessExpired] = useState(false);
  const [myDayOpen, setMyDayOpen] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const cartRef = useRef(cart);
  const setCartNow = useCallback((next: CartLine[]) => {
    cartRef.current = next;
    setCart(next);
  }, []);
  const cartOpener = useRef<HTMLElement | null>(null);
  const optionOpener = useRef<HTMLElement | null>(null);
  const cartPanel = useRef<HTMLDivElement | null>(null);
  const pendingRef = useRef(false);
  const [barElement, setBarElement] = useState<HTMLDivElement | null>(null);
  const [barHeight, setBarHeight] = useState(0);
  const [mobile, setMobile] = useState(
    () => window.matchMedia?.("(max-width: 767px)").matches ?? false,
  );
  const [publicDialogOpen, setPublicDialogOpen] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 767px)");
    if (!media) return;
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [cartReadySlug, setCartReadySlug] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [customer, setCustomer] = useState(emptyCustomer);
  const [payment, setPayment] = useState<PaymentFields>(emptyPayment);
  const [preparation, setPreparation] = useState<PreparedCheckout>();
  const [atPayment, setAtPayment] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [uncertainOrder, setUncertainOrder] = useState<Record<string, unknown>>();
  const [focusDetails, setFocusDetails] = useState(false);
  const checkoutAction = useRef(false);
  const [reviewedPrices, setReviewedPrices] = useState("");
  const [priceNotice, setPriceNotice] = useState("");
  const [checkingPrices, setCheckingPrices] = useState(false);
  const [success, setSuccess] = useState<{
    orderNumber: string;
    total: string | number;
    proofSubmitted?: boolean;
  }>();
  const [choosing, setChoosing] = useState<LandingCatalogItem>();
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID().replaceAll("-", "_"),
  );
  const page = useQuery({
    queryKey: ["public-landing-page", slug],
    queryFn: ({ signal }) =>
      api<PublicLandingPage>(`/public/landing-pages/${encodeURIComponent(slug)}`, { signal }),
    retry: false,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchInterval: 30_000,
  });
  const policy = page.data?.checkoutPolicy ?? defaultCheckoutPolicy;
  useEffect(() => {
    if (preparation && preparation.policy.revision !== policy.revision) {
      setAtPayment(false);
      setFocusDetails(true);
      setCheckoutError(
        "Checkout settings changed. Review your details before continuing. If you already paid, keep your original payment details.",
      );
    }
  }, [preparation, policy.revision]);
  const storageKey =
    page.data?.pageId && page.data.businessId
      ? `miss-v-cart:${page.data.businessId}:${page.data.pageId}`
      : cartKey(slug);
  const analytics = useLandingAnalytics(
    slug,
    page.data?.pageId,
    page.data?.analyticsEnabled === true,
  );
  const cartPage = useRef(page.data);
  cartPage.current = page.data;
  const hasPageData = Boolean(page.data);
  const loadedPageId = page.data?.pageId;
  useEffect(() => {
    // The initial fragment may resolve before the asynchronous storefront exists.
    if (!loadedPageId || !window.location.hash) return;
    const target = document.getElementById(window.location.hash.slice(1));
    if (!target?.matches("[data-lp-motion-section]")) return;
    const frame = requestAnimationFrame(() =>
      target.scrollIntoView({ block: "start", behavior: "instant" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [loadedPageId]);
  useEffect(() => {
    setAccessExpired(false);
    if (!page.data?.publicAccessEndsAt) return;
    const remaining =
      Date.parse(page.data.publicAccessEndsAt) -
      Date.parse(page.data.serverTime ?? new Date().toISOString()) -
      Math.max(0, Date.now() - page.dataUpdatedAt);
    const deadline = Date.now() + remaining;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const delay = deadline - Date.now();
      if (delay > 0) timer = setTimeout(check, Math.min(2147483647, delay));
      else {
        setAccessExpired(true);
        void page.refetch();
      }
    };
    check();
    return () => clearTimeout(timer);
  }, [page.data?.publicAccessEndsAt, page.data?.serverTime, page.dataUpdatedAt, page.refetch]);
  useEffect(() => {
    if (!page.data?.nextTransitionAt) return;
    const delay =
      Date.parse(page.data.nextTransitionAt) -
      Date.parse(page.data.serverTime ?? new Date().toISOString());
    const timer = setTimeout(
      () => void page.refetch(),
      Math.min(2147483647, Math.max(50, delay + 100)),
    );
    return () => clearTimeout(timer);
  }, [page.data?.nextTransitionAt, page.data?.serverTime, page.refetch]);
  const now = useCatalogPricingClock(
    (page.data?.catalogItems ?? []).map((item) => item.discount),
    page.data?.serverTime,
    page.dataUpdatedAt,
  );
  const boundary = useRef("");
  useEffect(() => {
    const next = (page.data?.catalogItems ?? [])
      .map((item) => {
        const discount = item.discount;
        return discount
          ? `${discount.id}:${now >= Date.parse(discount.startsAt)}:${now >= Date.parse(discount.endsAt)}`
          : "";
      })
      .join("|");
    if (boundary.current && boundary.current !== next) void page.refetch();
    boundary.current = next;
  }, [now, page.data?.catalogItems, page.refetch]);
  const pricedCart = useMemo(
    () =>
      cart.map((line) => {
        const item = page.data?.catalogItems.find(
          (candidate) =>
            candidate.sourceType === line.sourceType && candidate.sourceId === line.sourceId,
        );
        const variant = item?.variants.find((candidate) => candidate.variantId === line.variantId);
        if (!item || (line.variantId && !variant))
          return { ...line, pack: undefined, unavailable: true };
        const price = effectivePrice(variant ?? item, now, item.discount);
        const pack = item.description?.split("·", 1)[0]?.trim();
        return {
          pack:
            pack &&
            /^\d+(?:[.,]\d+)?\s*(?:kg|g|lb|oz|ml|l|packs?|pcs?|pieces?|bundles?|bunch(?:es)?)$/i.test(
              pack,
            )
              ? pack
              : undefined,
          ...line,
          unitPrice: price,
          originalPrice: Number((variant ?? item).originalPrice ?? price),
          unavailable:
            !item.isAvailable ||
            item.effectiveActive === false ||
            (variant ? !variant.isAvailable : item.variants.length > 0),
        };
      }),
    [cart, page.data?.catalogItems, now],
  );
  const pricingSignature = JSON.stringify([
    pricedCart.map((line) => [line.key, line.quantity, line.unitPrice, line.unavailable]),
    page.data?.variant.commerce,
  ]);
  const pricesNeedReview = checkout && pricingSignature !== reviewedPrices;
  const chosenItem = page.data?.catalogItems.find((item) => item.key === choosing?.key);
  useEffect(() => {
    if (!page.data) return;
    document.title = page.data.siteTitle;
    let description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!description) {
      description = document.createElement("meta");
      description.name = "description";
      document.head.appendChild(description);
    }
    description.content = page.data.seoDescription;
  }, [page.data]);
  useEffect(() => {
    if (!hasPageData || !cartPage.current) return;
    try {
      const current = localStorage.getItem(storageKey);
      const legacy = current ? null : localStorage.getItem(cartKey(slug));
      const stored = current ?? legacy;
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      setCartNow(
        Array.isArray(parsed)
          ? parsed.filter((line): line is CartLine =>
              Boolean(
                line &&
                  typeof line.key === "string" &&
                  typeof line.sourceId === "string" &&
                  ["MENU_ITEM", "PRODUCT"].includes(line.sourceType) &&
                  Number.isInteger(line.quantity) &&
                  line.quantity > 0 &&
                  line.quantity <= 99 &&
                  Number.isFinite(line.unitPrice) &&
                  (!legacy ||
                    cartPage.current?.catalogItems.some(
                      (item) =>
                        item.sourceType === line.sourceType && item.sourceId === line.sourceId,
                    )),
              ),
            )
          : [],
      );
    } catch {
      setCartNow([]);
    }
    setCartReadySlug(storageKey);
  }, [storageKey, hasPageData, slug, setCartNow]);
  useEffect(() => {
    if (cartReadySlug !== storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(cart));
    } catch {
      /* Keep the current cart usable when storage is unavailable. */
    }
  }, [cart, cartReadySlug, storageKey]);
  const cartCount = cart.reduce((total, line) => total + line.quantity, 0);
  const cartTotal = useMemo(
    () =>
      pricedCart.reduce(
        (total, line) => total + Math.round(line.unitPrice * 100) * line.quantity,
        0,
      ) / 100,
    [pricedCart],
  );
  const order = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api<{
        orderNumber: string;
        status: string;
        total: string | number;
        proofSubmitted?: boolean;
      }>(`/public/landing-pages/${encodeURIComponent(slug)}/orders`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (result) => {
      setSuccess(result);
      setUncertainOrder(undefined);
      setCustomer(emptyCustomer);
      setPayment(emptyPayment);
      setPreparation(undefined);
      setAtPayment(false);
      setCheckoutError("");
      setCartNow([]);
      setCheckout(false);
      setIdempotencyKey(crypto.randomUUID().replaceAll("-", "_"));
    },
    onSettled: () => {
      pendingRef.current = false;
    },
    onError: async (error, payload) => {
      setCheckoutError(error.message);
      if (!(error instanceof ApiError) || error.status >= 500 || error.status === 429) {
        setUncertainOrder(payload);
        return;
      }
      setUncertainOrder(undefined);
      if (
        error.code === "CHECKOUT_SETTINGS_CHANGED" ||
        error.code === "PAYMENT_PREPARATION_EXPIRED" ||
        error.code === "CUSTOMER_EMAIL_REQUIRED"
      ) {
        setAtPayment(false);
        setFocusDetails(true);
        await page.refetch();
      }
      if (error.status === 404) await page.refetch();
      if (error.code === "PAYMENT_PROOF_INVALID") {
        setPayment((current) => ({ ...current, proofId: undefined }));
      }
      if (
        error instanceof ApiError &&
        ["PRICES_CHANGED", "PRODUCT_NOT_ACTIVE_NOW"].includes(error.code ?? "")
      ) {
        setReviewedPrices("");
        setPriceNotice(error.message);
        await page.refetch();
      }
      toast.error(error.message);
    },
  });

  function addLine(
    item: LandingCatalogItem,
    variant?: LandingCatalogVariant,
    quantity = 1,
    shopNow = false,
  ): CartAddResult {
    const currentItem = cartPage.current?.catalogItems.find(
      (candidate) =>
        candidate.key === item.key &&
        candidate.sourceType === item.sourceType &&
        candidate.sourceId === item.sourceId,
    );
    if (pendingRef.current || order.isPending || uncertainOrder)
      return { acceptedQuantity: 0, rejectionReason: "PENDING_SUBMISSION" };
    if (!currentItem) return { acceptedQuantity: 0, rejectionReason: "UNAVAILABLE_SELECTION" };
    const currentVariant =
      variant &&
      currentItem.variants.find((candidate) => candidate.variantId === variant.variantId);
    if (variant && !currentVariant)
      return { acceptedQuantity: 0, rejectionReason: "UNAVAILABLE_SELECTION" };
    const line = lineFromItem(currentItem, currentVariant, now);
    const current = cartRef.current;
    const existing = current.find((candidate) => candidate.key === line.key);
    const result = getCartAddResult({
      item: currentItem,
      variant: currentVariant,
      requestedQuantity: quantity,
      currentQuantity: existing?.quantity ?? 0,
      pending: order.isPending || Boolean(uncertainOrder),
    });
    if (!result.acceptedQuantity) return result;
    setSuccess(undefined);
    line.quantity = result.acceptedQuantity;
    const next = existing
      ? current.map((candidate) =>
          candidate.key === line.key
            ? { ...candidate, quantity: candidate.quantity + result.acceptedQuantity }
            : candidate,
        )
      : [...current, line];
    setCartNow(next);
    setChoosing(undefined);
    if (page.data?.variant.schemaVersion !== 2 || shopNow) {
      setSuccess(undefined);
      setCheckout(false);
      captureCartOpener();
      setCartOpen(true);
    }
    return result;
  }

  function handleAdd(
    item: LandingCatalogItem,
    variant?: LandingCatalogVariant,
    quantity = 1,
    shopNow = false,
  ): CartAddResult {
    const currentItem = cartPage.current?.catalogItems.find(
      (candidate) =>
        candidate.key === item.key &&
        candidate.sourceType === item.sourceType &&
        candidate.sourceId === item.sourceId,
    );
    if (!currentItem)
      return {
        acceptedQuantity: 0,
        rejectionReason:
          pendingRef.current || order.isPending || uncertainOrder
            ? "PENDING_SUBMISSION"
            : "UNAVAILABLE_SELECTION",
      };
    if (currentItem.variants.length && !variant) {
      if (
        !pendingRef.current &&
        !order.isPending &&
        !uncertainOrder &&
        currentItem.isAvailable &&
        currentItem.effectiveActive !== false
      ) {
        optionOpener.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setChoosing(currentItem);
      }
      return {
        acceptedQuantity: 0,
        rejectionReason:
          pendingRef.current || order.isPending || uncertainOrder
            ? "PENDING_SUBMISSION"
            : "UNAVAILABLE_SELECTION",
      };
    }
    return addLine(item, variant, quantity, shopNow);
  }

  function changeQuantity(key: string, quantity: number) {
    if (pendingRef.current || order.isPending || uncertainOrder) return;
    const line = cartRef.current.find((candidate) => candidate.key === key);
    if (!line) return;
    if (quantity > line.quantity) {
      const item = cartPage.current?.catalogItems.find(
        (candidate) =>
          candidate.sourceType === line.sourceType && candidate.sourceId === line.sourceId,
      );
      const variant = item?.variants.find((candidate) => candidate.variantId === line.variantId);
      if (
        !item ||
        (line.variantId && !variant) ||
        !getCartAddResult({ item, variant, currentQuantity: line.quantity }).acceptedQuantity
      )
        return;
    }
    setCartNow(
      quantity <= 0
        ? cartRef.current.filter((candidate) => candidate.key !== key)
        : cartRef.current.map((candidate) =>
            candidate.key === key ? { ...candidate, quantity: Math.min(99, quantity) } : candidate,
          ),
    );
  }
  function captureCartOpener() {
    const detailOpener = document.querySelector<HTMLElement>("[data-lp-detail-opener]");
    const active = document.activeElement;
    cartOpener.current =
      detailOpener ??
      (choosing && optionOpener.current
        ? optionOpener.current
        : active instanceof HTMLElement && active !== document.body
          ? active
          : cartOpener.current);
  }

  const checkoutEndpoint = `/public/landing-pages/${encodeURIComponent(slug)}`;
  function checkoutCart(fulfillmentMethod: "PICKUP" | "DELIVERY") {
    return {
      idempotencyKey,
      fulfillmentMethod,
      deliveryAddress: fulfillmentMethod === "DELIVERY" ? customer.deliveryAddress.trim() : "",
      items: pricedCart.map((line) => ({
        sourceType: line.sourceType,
        sourceId: line.sourceId,
        variantId: line.variantId,
        quantity: line.quantity,
        expectedUnitPrice: line.unitPrice,
      })),
      expectedTotal: Number(
        (cartTotal + (fulfillmentMethod === "DELIVERY" ? commerce.deliveryFee : 0)).toFixed(2),
      ),
    };
  }
  function canSubmit() {
    return Boolean(
      pricedCart.length &&
        minimumReached &&
        !pricesNeedReview &&
        !priceNotice &&
        !page.isFetching &&
        !page.isError &&
        !pricedCart.some((line) => line.unavailable) &&
        !order.isPending &&
        !pendingRef.current,
    );
  }
  async function preparePayment(fulfillment: "PICKUP" | "DELIVERY") {
    return api<PreparedCheckout>(`${checkoutEndpoint}/checkout/prepare`, {
      method: "POST",
      body: JSON.stringify(checkoutCart(fulfillment)),
    });
  }
  function routeCheckoutError(error: unknown) {
    const message = error instanceof Error ? error.message : "Checkout could not be refreshed.";
    setCheckoutError(message);
    if (
      error instanceof ApiError &&
      ["PRICES_CHANGED", "PRODUCT_NOT_ACTIVE_NOW"].includes(error.code ?? "")
    ) {
      setReviewedPrices("");
      setPriceNotice(message);
      void page.refetch();
    }
    if (
      error instanceof ApiError &&
      (error.status === 404 || error.code === "CHECKOUT_SETTINGS_CHANGED")
    )
      void page.refetch();
  }
  function submitOrder(fulfillmentMethod: "PICKUP" | "DELIVERY", prepared?: PreparedCheckout) {
    if (!canSubmit()) return;
    const evidence =
      prepared?.capability && payment.method && payment.proofId && payment.localTime
        ? {
            senderName: payment.senderName.trim(),
            reference: payment.reference.trim(),
            amount: payment.amount.trim(),
            paidAt: new Date(`${payment.localTime}+08:00`).toISOString(),
            timeZone: paymentTimeZone,
            sendingBank: payment.sendingBank.trim(),
            note: payment.note.trim(),
            proofId: payment.proofId,
            capability: prepared.capability,
          }
        : undefined;
    if (policy.requirePaymentProof && (!evidence || prepared?.policy.revision !== policy.revision))
      return;
    pendingRef.current = true;
    setCheckoutError("");
    order.mutate({
      ...checkoutCart(fulfillmentMethod),
      analyticsSessionId: analytics.sessionId(),
      customer: {
        firstName: customer.firstName.trim(),
        lastName: customer.lastName.trim(),
        middleName: customer.middleName.trim(),
        suffix: customer.suffix.trim(),
        phone: customer.phone.trim(),
        email: customer.email.trim(),
      },
      expectedPolicyRevision: policy.revision,
      paymentMethod: evidence
        ? payment.method
        : fulfillmentMethod === "DELIVERY"
          ? "CASH_ON_DELIVERY"
          : "PAY_ON_PICKUP",
      paymentSubmission: evidence,
      customerNotes: customer.customerNotes.trim(),
    });
  }
  async function continueCheckout(fulfillment: "PICKUP" | "DELIVERY") {
    if (!canSubmit() || checkoutAction.current) return;
    setCheckoutError("");
    setCustomer({ ...customer, fulfillment });
    if (!policy.requirePaymentProof) {
      submitOrder(fulfillment);
      return;
    }
    checkoutAction.current = true;
    setPreparing(true);
    try {
      const next = await preparePayment(fulfillment);
      if (policy.revision !== next.policy.revision) await page.refetch();
      if (next.policy.requireCustomerEmail && !customer.email.trim()) {
        setCheckoutError("Enter your email address before continuing.");
        return;
      }
      if (!next.policy.requirePaymentProof) {
        setCheckoutError("Payment settings changed. Review your order before continuing.");
        return;
      }
      if (preparation && next.policy.revision !== preparation.policy.revision && payment.method) {
        const oldAccount = preparation.policy.methods.find(
          (method) => method.method === payment.method,
        );
        const newAccount = next.policy.methods.find((method) => method.method === payment.method);
        if (
          !newAccount ||
          !oldAccount ||
          oldAccount.accountName !== newAccount.accountName ||
          oldAccount.accountNumber !== newAccount.accountNumber ||
          oldAccount.bankName !== newAccount.bankName ||
          oldAccount.branch !== newAccount.branch
        ) {
          setPayment({ ...payment, proofId: undefined });
          setCheckoutError(
            "The receiving account changed. If you already paid, contact the store before making another transfer.",
          );
        }
      }
      setPreparation(next);
      setAtPayment(true);
    } catch (error) {
      routeCheckoutError(error);
    } finally {
      checkoutAction.current = false;
      setPreparing(false);
    }
  }

  async function uploadPayment(file?: File) {
    if (checkoutAction.current || !payment.method || !customer.fulfillment) return;
    setCheckoutError("");
    setPayment((current) => ({ ...current, file, proofId: undefined }));
    if (!file) return;
    if (!paymentImageTypes.includes(file.type) || file.size > 10 * 1024 * 1024 || !file.size) {
      setPayment((current) => ({ ...current, file: undefined }));
      setCheckoutError("Choose a JPEG, PNG, or WebP screenshot up to 10 MiB.");
      return;
    }
    checkoutAction.current = true;
    setUploading(true);
    try {
      const next = await preparePayment(customer.fulfillment);
      if (!next.capability || next.policy.revision !== preparation?.policy.revision) {
        setAtPayment(false);
        await page.refetch();
        setCheckoutError(
          "Payment settings changed. Review the current payment options before uploading.",
        );
        return;
      }
      const result = await api<{ proofId: string }>(`${checkoutEndpoint}/payment-proofs`, {
        method: "POST",
        body: file,
        headers: {
          "Content-Type": file.type,
          "X-Payment-Method": payment.method,
          "X-Payment-Capability": next.capability,
        },
      });
      setPreparation(next);
      setPayment((current) => ({ ...current, proofId: result.proofId }));
    } catch (error) {
      routeCheckoutError(error);
    } finally {
      checkoutAction.current = false;
      setUploading(false);
    }
  }

  const farmBasket =
    page.data?.variant.theme.motionStyle === "FARM_MARKET" &&
    page.data.variant.sections?.some(
      (s) =>
        s.enabled &&
        s.components.some((c) => c.enabled && c.type === "HEADER" && c.content.showCart),
    ) &&
    page.data.variant.sections?.some(
      (s) =>
        s.enabled &&
        s.components.some(
          (c) =>
            c.enabled &&
            (c.type === "CATALOG" || c.type === "MENU") &&
            c.appearance?.cardLayout === "OVERHEAD_MARKET" &&
            c.appearance.orderPresentation === "INLINE_SUMMARY",
        ),
    );
  const barVisible =
    !farmBasket &&
    mobile &&
    cartCount > 0 &&
    Boolean(
      page.data?.variant.commerce?.orderingEnabled ??
        defaultLandingPageCommerceSettings.orderingEnabled,
    ) &&
    (page.data?.variant.schemaVersion !== 2 || page.data.variant.goal === "SHOP") &&
    !publicDialogOpen &&
    !myDayOpen &&
    !choosing &&
    !cartOpen;
  useEffect(() => {
    const element = barElement;
    if (!element || !barVisible) {
      setBarHeight(0);
      return;
    }
    const measure = () => setBarHeight(element.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [barElement, barVisible]);

  if (page.isLoading)
    return (
      <div className="mx-auto max-w-6xl p-6">
        <PageSkeleton cards={4} />
      </div>
    );
  if (accessExpired || (page.error instanceof ApiError && page.error.status === 404))
    return (
      <main className="grid min-h-screen place-items-center bg-blush-50 p-6 text-center">
        <div>
          <p className="font-display text-5xl font-bold text-pink-700">404</p>
          <h1 className="mt-3 text-2xl font-bold">This page is currently unavailable</h1>
          <p className="mt-2 text-sm text-stone-500">
            Check the link or ask the business owner for the current address.
          </p>
        </div>
      </main>
    );
  if (!page.data)
    return (
      <main className="grid min-h-screen place-items-center p-6 text-center" role="alert">
        <div>
          <h1>Unable to load this page</h1>
          <p>Please check your connection and try again.</p>
          <Button onClick={() => void page.refetch()}>Retry</Button>
        </div>
      </main>
    );
  const commerce: LandingPageCommerceSettings = {
    ...defaultLandingPageCommerceSettings,
    ...page.data.variant.commerce,
    fulfillmentMethods:
      page.data.variant.commerce?.fulfillmentMethods ??
      defaultLandingPageCommerceSettings.fulfillmentMethods,
    paymentMethods:
      page.data.variant.commerce?.paymentMethods ??
      defaultLandingPageCommerceSettings.paymentMethods,
  };
  const minimumReached = cartTotal >= commerce.minimumOrder;
  if (page.data.variant.schemaVersion === 2 && page.data.variant.goal !== "SHOP")
    commerce.orderingEnabled = false;
  const sections = normalizeLandingSections(page.data.variant);
  const inline =
    page.data.variant.schemaVersion === 2 &&
    commerce.orderingEnabled &&
    sections.some(
      (s) =>
        s.enabled &&
        s.components.some((c) => c.enabled && c.appearance?.orderPresentation === "INLINE_SUMMARY"),
    );
  const contactSection = sections.find(
    (s) =>
      s.enabled &&
      s.components.some(
        (c) => c.enabled && c.id === commerce.contactBlockId && c.type === "CONTACT",
      ),
  );
  const contact = sections
    .filter((s) => s.enabled)
    .flatMap((s) => s.components)
    .find((c) => c.id === commerce.contactBlockId && c.type === "CONTACT" && c.enabled);
  const myDayContactSection = sections.find(
    (section) =>
      section.enabled &&
      section.components.some(
        (component) =>
          component.enabled &&
          component.type === "CONTACT" &&
          (component.content.phone ||
            component.content.email ||
            component.content.facebookUrl ||
            component.content.instagramUrl),
      ),
  );
  const busyCheckout = order.isPending || preparing || uploading;
  function reviewUpdatedPrices() {
    setReviewedPrices(pricingSignature);
    setPriceNotice("");
    if (atPayment) {
      setAtPayment(false);
      setFocusDetails(true);
      setCheckoutError(
        "Review the updated total. If you already paid, keep your original payment details.",
      );
    }
  }
  const contactLink = myDayContactSection ?? contactSection;
  const checkoutSupport = (policy.requirePaymentProof || preparation) && contactLink && (
    <Button
      type="button"
      variant="ghost"
      className="h-auto whitespace-normal p-0 text-left underline"
      onClick={() => {
        setCartOpen(false);
        window.setTimeout(
          () => document.getElementById(contactLink.id)?.scrollIntoView({ block: "start" }),
          0,
        );
      }}
    >
      Contact the store about a payment
    </Button>
  );
  const checkoutBlocked =
    pricesNeedReview ||
    Boolean(priceNotice) ||
    page.isError ||
    pricedCart.some((line) => line.unavailable) ||
    !minimumReached;
  const checkoutForm = uncertainOrder ? (
    <div data-lp-motion="status" className="mt-5 space-y-3" role="status">
      <p>
        We could not confirm whether your order was received. Retry to check and complete the same
        submission.
      </p>
      {checkoutError && <p>{checkoutError}</p>}
      <Button
        disabled={order.isPending}
        onClick={() => {
          if (pendingRef.current) return;
          pendingRef.current = true;
          order.mutate(uncertainOrder);
        }}
      >
        Retry order submission
      </Button>
    </div>
  ) : atPayment &&
    preparation &&
    policy.requirePaymentProof &&
    !pricesNeedReview &&
    !priceNotice ? (
    <CheckoutPayment
      methods={preparation.policy.methods}
      total={preparation.total}
      customer={checkoutName(customer)}
      fulfillment={customer.fulfillment === "DELIVERY" ? "Delivery" : "Pickup"}
      value={payment}
      onChange={setPayment}
      onFile={(file) => void uploadPayment(file)}
      onRetry={() => void uploadPayment(payment.file)}
      uploading={uploading}
      busy={order.isPending}
      blocked={checkoutBlocked || page.isFetching}
      error={checkoutError}
      onBack={() => {
        setAtPayment(false);
        setFocusDetails(true);
      }}
      onSubmit={() => {
        if (customer.fulfillment) {
          if (checkoutCart(customer.fulfillment).expectedTotal !== Number(preparation.total)) {
            setAtPayment(false);
            setFocusDetails(true);
            setCheckoutError(
              "Review the updated total before submitting. If you already paid, keep your original payment details.",
            );
            return;
          }
          submitOrder(customer.fulfillment, preparation);
        }
      }}
    />
  ) : (
    <CheckoutDetails
      subtotal={cartTotal}
      theme={page.data.variant.schemaVersion === 2 ? page.data.variant.theme : undefined}
      settings={commerce}
      value={customer}
      onChange={setCustomer}
      pending={busyCheckout}
      blocked={checkoutBlocked || page.isFetching}
      proofRequired={policy.requirePaymentProof}
      emailRequired={policy.requireCustomerEmail === true}
      error={checkoutError}
      focus={focusDetails}
      onBack={() => setCheckout(false)}
      onContinue={(fulfillment) => void continueCheckout(fulfillment)}
    />
  );
  const openCart = () => {
    captureCartOpener();
    setSuccess(undefined);
    if (!checkout) setAtPayment(false);
    setCartOpen(true);
  };
  async function beginCheckout() {
    analytics.track("checkout_started");
    setCheckingPrices(true);
    const result = await page.refetch();
    setCheckingPrices(false);
    if (result.isError) {
      toast.error("Unable to refresh prices. Please try again.");
      return;
    }
    setReviewedPrices(pricingSignature);
    setPriceNotice("");
    setSuccess(undefined);
    setAtPayment(false);
    setCheckout(true);
  }
  const barAvailable = !farmBasket && mobile && commerce.orderingEnabled && cartCount > 0;
  const showBar = barVisible;
  const themeStyle = landingThemeStyle(page.data.variant.theme);
  const refreshWarning = page.isError ? (
    <div role="status" className="lp-refresh-warning">
      Unable to refresh this page. Your current information is retained.{" "}
      <Button type="button" variant="outline" onClick={() => void page.refetch()}>
        Retry
      </Button>
    </div>
  ) : null;
  const farmHeader = sections
    .filter((section) => section.enabled)
    .flatMap((section) => section.components)
    .find((block) => block.type === "HEADER" && block.enabled);
  const receiptTitle =
    farmHeader?.type === "HEADER"
      ? [farmHeader.content.brand, farmHeader.content.tagline].filter(Boolean).join(" ")
      : page.data.siteTitle;
  const inlineOrder = inline ? (
    <div className="space-y-5">
      {farmBasket ? (
        <div className="lp-farm-ticket">
          <h3 data-lp-motion="heading">{receiptTitle || "Order summary"}</h3>
          <span role="status">
            {cartCount} item{cartCount === 1 ? "" : "s"}
          </span>
        </div>
      ) : (
        <>
          <h3 data-lp-motion="heading">Shopping cart summary</h3>
          <p role="status" className="text-sm">
            {cartCount
              ? `${cartCount} item${cartCount === 1 ? "" : "s"} in your cart`
              : "Your cart is empty. Choose from the collection."}
          </p>
        </>
      )}
      {farmBasket && !cartCount && !success && (
        <p>Your basket is empty. Choose a product to get started.</p>
      )}
      {pricedCart.map((line) => (
        <div
          key={line.key}
          data-lp-motion="card"
          className={`border-b pb-4 text-sm ${farmBasket ? "lp-farm-line" : ""}`}
        >
          {farmBasket && (
            <strong className="float-right ml-2">
              {formatPeso(line.unitPrice * line.quantity)}
            </strong>
          )}
          {farmBasket ? (
            <div className="lp-farm-line-name">
              <strong>{line.name}</strong>
              {line.variantName && <p>{line.variantName}</p>}
              <small>
                {line.pack && `${line.pack} · `}
                {formatPeso(line.unitPrice)} each
              </small>
            </div>
          ) : (
            <>
              <strong>{line.name}</strong>
              {line.variantName && <p>{line.variantName}</p>}
              <p>{formatPeso(line.unitPrice)} each</p>
            </>
          )}
          {line.unavailable && <p role="alert">Unavailable — remove this item</p>}
          <div
            className={farmBasket ? "lp-farm-quantity" : "mt-2 flex flex-wrap items-center gap-2"}
          >
            <Button
              size="icon"
              variant="outline"
              disabled={order.isPending}
              aria-label={`Remove one ${line.name}`}
              onClick={() => changeQuantity(line.key, line.quantity - 1)}
            >
              −
            </Button>
            <span>{line.quantity}</span>
            <Button
              size="icon"
              variant="outline"
              disabled={order.isPending || line.quantity >= 99 || line.unavailable}
              aria-label={`Add one ${line.name}`}
              onClick={() => changeQuantity(line.key, line.quantity + 1)}
            >
              +
            </Button>
            {!farmBasket && (
              <Button
                variant="ghost"
                disabled={order.isPending}
                onClick={() => changeQuantity(line.key, 0)}
              >
                Remove
              </Button>
            )}
          </div>
          {farmBasket && (
            <Button
              variant="ghost"
              className="lp-farm-remove"
              aria-label={`Remove ${line.name}`}
              disabled={order.isPending}
              onClick={() => changeQuantity(line.key, 0)}
            >
              Remove
            </Button>
          )}
        </div>
      ))}
      <p className={farmBasket ? "lp-farm-total" : "flex justify-between"}>
        <strong>Subtotal</strong>
        <strong>{formatPeso(cartTotal)}</strong>
      </p>
      {commerce.deliveryFee > 0 && (
        <p className="text-sm">Delivery fee, if selected: {formatPeso(commerce.deliveryFee)}</p>
      )}
      {!minimumReached && (
        <p role="status" className="text-sm">
          Minimum order: {formatPeso(commerce.minimumOrder)}
        </p>
      )}
      {success ? (
        <div data-lp-motion="status" role="status">
          <strong>Order received: {success.orderNumber}</strong>
          <p>Total: {formatPeso(success.total)}</p>
          {success.proofSubmitted && <p>Your store will review your order and payment proof.</p>}
        </div>
      ) : checkout && !cartOpen ? (
        <>
          {(pricesNeedReview || priceNotice) && (
            <div role="alert">
              <p>{priceNotice || "Prices changed. Review the updated total."}</p>
              <Button disabled={page.isFetching} onClick={reviewUpdatedPrices}>
                I reviewed the updated total
              </Button>
            </div>
          )}
          {checkoutForm}
          {checkoutSupport}
        </>
      ) : (
        <Button
          className="w-full"
          style={{
            background: page.data.variant.theme.primaryColor,
            color: contrastingButtonText(page.data.variant.theme.primaryColor),
            whiteSpace: "normal",
            height: "auto",
            minHeight: 44,
          }}
          disabled={
            !cart.length ||
            !minimumReached ||
            checkingPrices ||
            pricedCart.some((l) => l.unavailable)
          }
          onClick={() => void beginCheckout()}
        >
          {checkingPrices ? "Checking prices…" : "Review and place order"}
        </Button>
      )}
      {contact && !farmBasket && (
        <div id={contactSection?.id} className="border-t pt-5" data-lp-motion-section="">
          {contactSection?.anchor && contactSection.anchor !== contactSection.id && (
            <span id={contactSection.anchor} />
          )}
          <MotionSection settings={contactSection?.motion}>
            <MotionBlock cue identity={`section:${contactSection?.id}`} />
            <MotionBlock owner="CONTACT" settings={contact.motion} identity={contact.id}>
              <StorefrontBlock
                block={contact}
                context={{
                  theme: page.data.variant.theme,
                  goal: page.data.variant.goal ?? "SHOP",
                  sections,
                  catalogItems: page.data.catalogItems ?? [],
                }}
              />
            </MotionBlock>
          </MotionSection>
        </div>
      )}
    </div>
  ) : undefined;
  return (
    <LandingMotionProvider
      level={page.data.variant.theme.motionLevel}
      style={page.data.variant.theme.motionStyle}
    >
      {page.data.analyticsEnabled && (
        <aside
          aria-label="Visitor analytics preference"
          className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 border-b bg-stone-50 px-4 py-2 text-xs text-stone-600"
        >
          <p>
            {analytics.preference === "unknown"
              ? "Allow anonymous visitor statistics to help this business improve its page?"
              : `Visitor statistics: ${analytics.preference === "accepted" ? "allowed" : "declined"}.`}
          </p>
          <div className="flex gap-2">
            {analytics.preference !== "accepted" && (
              <Button size="sm" variant="outline" onClick={() => analytics.choose("accepted")}>
                Allow statistics
              </Button>
            )}
            {analytics.preference !== "declined" && (
              <Button size="sm" variant="outline" onClick={() => analytics.choose("declined")}>
                Decline statistics
              </Button>
            )}
          </div>
        </aside>
      )}
      {!cartOpen && refreshWarning}
      {page.data.pageId &&
        page.data.businessId &&
        page.data.serverTime &&
        page.data.myDayFrequency && (
          <MyDayDialog
            key={page.data.pageId}
            campaign={
              page.error instanceof ApiError && page.error.status === 404
                ? null
                : (page.data.myDay ?? null)
            }
            items={page.data.catalogItems ?? []}
            theme={page.data.variant.theme}
            businessId={page.data.businessId}
            pageId={page.data.pageId}
            frequency={page.data.myDayFrequency}
            serverTime={page.data.serverTime}
            receivedAt={page.dataUpdatedAt}
            fresh={!page.isError && !page.isFetching}
            blocked={publicDialogOpen || cartOpen || Boolean(choosing) || order.isPending}
            goal={page.data.variant.goal ?? "SHOP"}
            orderingEnabled={commerce.orderingEnabled}
            contactId={myDayContactSection?.id}
            onAdd={(item) => {
              handleAdd(item, undefined, 1, true);
            }}
            onOpenChange={setMyDayOpen}
          />
        )}
      <LandingPageRenderer
        theme={page.data.variant.theme}
        schemaVersion={page.data.variant.schemaVersion}
        template={page.data.variant.template}
        goal={page.data.variant.goal}
        sections={sections}
        menuItems={page.data.menuItems}
        catalogItems={page.data.catalogItems ?? []}
        onAddToCart={commerce.orderingEnabled ? handleAdd : undefined}
        cartPending={order.isPending}
        cartCount={cartCount}
        onOpenCart={openCart}
        onPublicDialogChange={setPublicDialogOpen}
        inlineOrder={inlineOrder}
        contactBlockId={farmBasket ? undefined : commerce.contactBlockId}
      />
      {!farmBasket && commerce.orderingEnabled && (page.data.catalogItems?.length ?? 0) > 0 && (
        <button
          type="button"
          className={`hidden md:flex fixed bottom-5 z-40 items-center gap-3 rounded-full px-5 py-3 font-bold shadow-2xl ${commerce.cartButtonPosition === "BOTTOM_LEFT" ? "left-5" : "right-5"}`}
          style={{
            background: page.data.variant.theme.primaryColor,
            color: contrastingButtonText(page.data.variant.theme.primaryColor),
          }}
          onClick={openCart}
        >
          <Icon icon="solar:cart-large-2-linear" className="size-5" /> {commerce.cartButtonLabel}{" "}
          {cartCount > 0 && cartCount}
        </button>
      )}
      {barAvailable && (
        <>
          {showBar && (
            <div
              className="lp-public-cart-bar-spacer"
              aria-hidden="true"
              style={{ height: barHeight ? barHeight + 16 : undefined }}
            />
          )}
          <div
            className={PUBLIC_CART_BAR_CLASS}
            ref={setBarElement}
            style={{
              ...themeStyle,
              background: undefined,
              color: undefined,
              display: showBar ? undefined : "none",
            }}
            hidden={!showBar}
          >
            <span>
              {cartCount} item{cartCount === 1 ? "" : "s"} · {formatPeso(cartTotal)}
            </span>
            <button type="button" onClick={openCart}>
              View cart
            </button>
          </div>
        </>
      )}

      <Dialog open={Boolean(choosing)} onOpenChange={(value) => !value && setChoosing(undefined)}>
        <LandingDialogContent
          className={`${STOREFRONT_PORTAL_CLASS} lp-commerce-panel`}
          style={themeStyle}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!cartOpen) restoreStorefrontFocus(optionOpener.current);
          }}
        >
          <DialogTitle data-lp-motion="heading">Choose {choosing?.name} options</DialogTitle>
          <DialogDescription data-lp-motion="copy">
            Select the size, color, or style before adding this item.
          </DialogDescription>
          <div className="mt-5 space-y-3">
            <LiveDiscountCountdown discount={chosenItem?.discount} />
            {chosenItem?.variants.map((variant) => (
              <button
                key={variant.variantId}
                type="button"
                disabled={!variant.isAvailable || !chosenItem.isAvailable}
                className="lp-option flex w-full items-center justify-between rounded-xl border p-4 text-left disabled:cursor-not-allowed disabled:opacity-45"
                onClick={() => addLine(chosenItem, variant)}
              >
                <div>
                  <p className="font-semibold">{variant.name}</p>
                  {variant.attributes.length > 0 && (
                    <p className="mt-1 text-xs text-stone-500">
                      {variant.attributes
                        .map((attribute) => `${attribute.name}: ${attribute.value}`)
                        .join(" · ")}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <div className="lp-commerce-price">
                    <CatalogDiscountPrice
                      liveCountdown
                      pricing={{ ...variant, discount: chosenItem.discount }}
                      now={now}
                      showCountdown={false}
                    />
                  </div>
                  <p className="text-xs text-stone-500">
                    {variant.isAvailable ? "Available" : "Unavailable"}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </LandingDialogContent>
      </Dialog>

      <Dialog
        open={cartOpen}
        onOpenChange={(open) => {
          setCartOpen(open);
          if (!open) setCheckout(false);
        }}
      >
        <LandingDialogContent
          className={`${STOREFRONT_PORTAL_CLASS} lp-commerce-panel max-w-xl`}
          ref={cartPanel}
          style={themeStyle}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreStorefrontFocus(cartOpener.current);
          }}
        >
          {refreshWarning}
          {success ? (
            <div className="py-5 text-center">
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-100 text-emerald-700">
                <Icon icon="solar:check-circle-bold" className="size-9" />
              </div>
              <DialogTitle data-lp-motion="heading" className="mt-5">
                Order received
              </DialogTitle>
              <DialogDescription data-lp-motion="copy">
                {success?.proofSubmitted
                  ? "Your store will review your order and payment proof."
                  : "The owner will review your order before confirming it."}
              </DialogDescription>
              <div className="lp-checkout-total mt-6 rounded-2xl p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-stone-500">
                  Order number
                </p>
                <p className="lp-commerce-price mt-1 text-2xl font-bold">{success.orderNumber}</p>
                <p className="mt-2 font-semibold">Total: {formatPeso(success.total)}</p>
              </div>
              <Button className="mt-6" onClick={() => setCartOpen(false)}>
                Continue browsing
              </Button>
            </div>
          ) : checkout ? (
            <>
              <DialogTitle data-lp-motion="heading">Checkout</DialogTitle>
              <DialogDescription data-lp-motion="copy">
                Your total will be verified when the order is submitted.
              </DialogDescription>
              {(pricesNeedReview || priceNotice) && (
                <div
                  role="alert"
                  className="mt-4 space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"
                >
                  <p>{priceNotice || "Prices have changed. Review the updated total below."}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page.isFetching}
                    onClick={reviewUpdatedPrices}
                  >
                    I reviewed the updated total
                  </Button>
                </div>
              )}
              {checkoutForm}
              {checkoutSupport}
            </>
          ) : (
            <>
              <DialogTitle data-lp-motion="heading">Your cart</DialogTitle>
              <DialogDescription data-lp-motion="copy">
                {cartCount
                  ? `${cartCount} item${cartCount === 1 ? "" : "s"} ready for checkout.`
                  : "Your cart is empty."}
              </DialogDescription>
              <div className="mt-5 space-y-4 lp-cart-lines">
                {pricedCart.map((line) => (
                  <div key={line.key} className="lp-cart-line border-b pb-4" data-lp-motion="card">
                    {line.mediaUrl ? (
                      <StoredImage
                        placeholder="skeleton"
                        src={line.mediaUrl}
                        alt={line.name}
                        className="lp-cart-line__image size-16 rounded-xl object-cover"
                      />
                    ) : (
                      <div className="lp-cart-line__image grid size-16 place-items-center rounded-xl">
                        <Icon icon="solar:box-linear" className="size-7" />
                      </div>
                    )}
                    <div className="lp-cart-line__details min-w-0">
                      <p className="font-semibold">{line.name}</p>
                      {line.variantName && (
                        <p className="text-xs text-stone-500">{line.variantName}</p>
                      )}
                      <p className="lp-commerce-price mt-1 text-sm font-bold">
                        {"originalPrice" in line && Number(line.originalPrice) > line.unitPrice && (
                          <del className="mr-2 font-normal text-stone-500">
                            {formatPeso(Number(line.originalPrice))}
                          </del>
                        )}
                        {formatPeso(line.unitPrice)}
                      </p>
                      {line.unavailable && (
                        <p className="text-xs text-red-700">Unavailable — remove from cart</p>
                      )}
                    </div>
                    <div className="lp-cart-line__controls flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={`Remove one ${line.name}`}
                        disabled={order.isPending}
                        onClick={() => changeQuantity(line.key, line.quantity - 1)}
                      >
                        <Icon icon="solar:minus-circle-linear" />
                      </Button>
                      <span className="w-8 text-center font-semibold">{line.quantity}</span>
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={`Add one ${line.name}`}
                        disabled={order.isPending || line.unavailable || line.quantity >= 99}
                        onClick={() => changeQuantity(line.key, line.quantity + 1)}
                      >
                        <Icon icon="solar:add-circle-linear" />
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="lp-cart-line__remove"
                      disabled={order.isPending}
                      onClick={() => {
                        changeQuantity(line.key, 0);
                        requestAnimationFrame(() => cartPanel.current?.focus());
                      }}
                    >
                      Remove {line.name}
                      {line.variantName ? ` (${line.variantName})` : ""}
                    </Button>
                  </div>
                ))}
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-pink-100 pt-5">
                <span className="font-semibold">Subtotal</span>
                <span className="lp-commerce-price text-xl font-bold">{formatPeso(cartTotal)}</span>
              </div>
              {!minimumReached && cart.length > 0 && (
                <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                  Add {formatPeso(commerce.minimumOrder - cartTotal)} more to reach the minimum
                  order of {formatPeso(commerce.minimumOrder)}.
                </p>
              )}
              <Button
                className="mt-4 w-full"
                disabled={
                  !cart.length ||
                  !minimumReached ||
                  checkingPrices ||
                  pricedCart.some((line) => line.unavailable)
                }
                onClick={() => void beginCheckout()}
              >
                {checkingPrices ? "Checking prices..." : "Continue to checkout"}
              </Button>
            </>
          )}
        </LandingDialogContent>
      </Dialog>
    </LandingMotionProvider>
  );
}
