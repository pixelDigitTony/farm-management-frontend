import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPeso } from "@/lib/utils";
import type { LandingPageCommerceSettings, LandingPageTheme } from "@/types/landing-page";
import { contrastingButtonText } from "./LandingPageRenderer";

export type CustomerDetails = {
  firstName: string;
  lastName: string;
  middleName: string;
  suffix: string;
  phone: string;
  email: string;
  deliveryAddress: string;
  customerNotes: string;
  fulfillment: "PICKUP" | "DELIVERY" | "";
};
export const emptyCustomer: CustomerDetails = {
  firstName: "",
  lastName: "",
  middleName: "",
  suffix: "",
  phone: "",
  email: "",
  deliveryAddress: "",
  customerNotes: "",
  fulfillment: "",
};
export function checkoutName(details: CustomerDetails) {
  return [details.firstName, details.middleName, details.lastName, details.suffix]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

export function CheckoutDetails({
  subtotal,
  theme,
  settings,
  value,
  onChange,
  onBack,
  onContinue,
  pending,
  blocked,
  proofRequired,
  emailRequired,
  error,
  focus = false,
  preview = false,
}: {
  subtotal: number;
  theme?: LandingPageTheme;
  settings: LandingPageCommerceSettings;
  value: CustomerDetails;
  onChange: (value: CustomerDetails) => void;
  onBack: () => void;
  onContinue: (method: "PICKUP" | "DELIVERY") => void;
  pending: boolean;
  blocked: boolean;
  proofRequired: boolean;
  emailRequired: boolean;
  error?: string;
  focus?: boolean;
  preview?: boolean;
}) {
  const [invalid, setInvalid] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const messageId = useId();
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  const selected = value.fulfillment;
  const fulfillment =
    selected && settings.fulfillmentMethods.includes(selected)
      ? selected
      : settings.fulfillmentMethods[0];
  const deliveryFee = fulfillment === "DELIVERY" ? settings.deliveryFee : 0;
  const update = (key: keyof CustomerDetails, text: string) => {
    if (invalid.startsWith(key)) setInvalid("");
    onChange({ ...value, [key]: text });
  };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fulfillment || pending || blocked) return;
    const field = [
      ["firstName", value.firstName.trim().length >= 1, "Enter your first name."],
      ["lastName", value.lastName.trim().length >= 1, "Enter your last name."],
      ["phone", value.phone.trim().length >= 1, "Enter your mobile number."],
      ["email", !emailRequired || Boolean(value.email.trim()), "Enter your email address."],
      [
        "deliveryAddress",
        fulfillment !== "DELIVERY" || value.deliveryAddress.trim().length >= 5,
        "Enter your delivery address.",
      ],
    ].find(([, valid]) => !valid);
    if (field) {
      setInvalid(`${field[0]}:${field[2]}`);
      (form.current?.elements.namedItem(String(field[0])) as HTMLElement | null)?.focus();
      return;
    }
    onContinue(fulfillment);
  }
  const fieldError = (field: string) => (invalid.startsWith(`${field}:`) ? messageId : undefined);
  return (
    <form ref={form} className="lp-checkout-form mt-5 space-y-4" onSubmit={submit}>
      <h3 data-lp-motion="heading" ref={heading} tabIndex={-1} className="text-lg font-semibold">
        Customer details
      </h3>
      <fieldset data-lp-motion="copy" disabled={pending} className="min-w-0 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="min-w-0" htmlFor={messageId + "-firstName"}>
            First name
            <Input
              id={messageId + "-firstName"}
              name="firstName"
              autoComplete="given-name"
              required
              maxLength={100}
              aria-describedby={fieldError("firstName")}
              value={value.firstName}
              onChange={(event) => update("firstName", event.target.value)}
            />
          </label>
          <label className="min-w-0" htmlFor={messageId + "-lastName"}>
            Last name
            <Input
              id={messageId + "-lastName"}
              name="lastName"
              autoComplete="family-name"
              required
              maxLength={100}
              aria-describedby={fieldError("lastName")}
              value={value.lastName}
              onChange={(event) => update("lastName", event.target.value)}
            />
          </label>
        </div>
        <details>
          <summary className="cursor-pointer text-sm">Additional name details (optional)</summary>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <label className="min-w-0" htmlFor={messageId + "-middleName"}>
              Middle name (optional)
              <Input
                id={messageId + "-middleName"}
                autoComplete="additional-name"
                maxLength={100}
                value={value.middleName}
                onChange={(event) => update("middleName", event.target.value)}
              />
            </label>
            <label className="min-w-0" htmlFor={messageId + "-suffix"}>
              Suffix (optional)
              <Input
                id={messageId + "-suffix"}
                autoComplete="honorific-suffix"
                maxLength={30}
                value={value.suffix}
                onChange={(event) => update("suffix", event.target.value)}
              />
            </label>
          </div>
        </details>
        <label className="block" htmlFor={messageId + "-phone"}>
          Mobile number
          <Input
            id={messageId + "-phone"}
            name="phone"
            autoComplete="tel"
            required
            maxLength={40}
            inputMode="tel"
            aria-describedby={fieldError("phone")}
            value={value.phone}
            onChange={(event) => update("phone", event.target.value)}
          />
        </label>
        <label className="block" htmlFor={messageId + "-email"}>
          {emailRequired ? "Email (required)" : "Email (optional)"}
          <Input
            id={messageId + "-email"}
            name="email"
            autoComplete="email"
            type="email"
            required={emailRequired}
            aria-describedby={fieldError("email")}
            maxLength={160}
            value={value.email}
            onChange={(event) => update("email", event.target.value)}
          />
        </label>
        <div>
          <p>How will you receive the order?</p>
          {(!fulfillment || (selected && selected !== fulfillment)) && (
            <p role="status">
              {fulfillment
                ? "Your previous delivery method is no longer available. Review the current selection."
                : "No fulfillment methods are currently available."}
            </p>
          )}
          <div
            className={`grid gap-3 ${settings.fulfillmentMethods.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}
          >
            {settings.fulfillmentMethods.map((option) => (
              <button
                key={option}
                type="button"
                className="lp-option rounded-xl border p-3 text-sm font-semibold"
                aria-pressed={option === fulfillment}
                style={
                  theme && option === fulfillment
                    ? {
                        background: theme.primaryColor,
                        color: contrastingButtonText(theme.primaryColor),
                      }
                    : undefined
                }
                onClick={() => onChange({ ...value, fulfillment: option })}
              >
                {option === "PICKUP" ? "Pickup" : "Delivery"}
              </button>
            ))}
          </div>
        </div>
        {fulfillment === "DELIVERY" && (
          <label className="block">
            Delivery address
            <textarea
              className="block min-h-24 w-full rounded-xl border p-3"
              name="deliveryAddress"
              autoComplete="street-address"
              required
              maxLength={500}
              aria-describedby={fieldError("deliveryAddress")}
              value={value.deliveryAddress}
              onChange={(event) => update("deliveryAddress", event.target.value)}
            />
          </label>
        )}
        <label className="block">
          Order notes (optional)
          <textarea
            className="block min-h-20 w-full rounded-xl border p-3"
            maxLength={1000}
            value={value.customerNotes}
            onChange={(event) => update("customerNotes", event.target.value)}
          />
        </label>
      </fieldset>
      <div data-lp-motion="copy" className="lp-checkout-total rounded-xl p-4 text-sm">
        <div className="flex justify-between gap-2">
          <span>Subtotal</span>
          <span>{formatPeso(subtotal)}</span>
        </div>
        {fulfillment === "DELIVERY" && (
          <div className="flex justify-between gap-2">
            <span>Delivery fee</span>
            <span>{formatPeso(deliveryFee)}</span>
          </div>
        )}
        <div className="flex justify-between gap-2 font-bold">
          <span>Total</span>
          <span>{formatPeso(subtotal + deliveryFee)}</span>
        </div>
        {fulfillment && !proofRequired && (
          <p className="mt-2 text-xs">
            {fulfillment === "DELIVERY" ? "Cash on delivery" : "Pay when you pick up the order"}.
          </p>
        )}
        {settings.checkoutInstructions && (
          <p className="mt-3 border-t pt-3 text-xs">{settings.checkoutInstructions}</p>
        )}
      </div>
      {invalid && (
        <p id={messageId} role="alert">
          {invalid.split(":")[1]}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div data-lp-motion="action" className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" disabled={pending} onClick={onBack}>
          Back to cart
        </Button>
        <Button
          type="submit"
          disabled={pending || blocked || !fulfillment}
          style={
            theme
              ? { background: theme.primaryColor, color: contrastingButtonText(theme.primaryColor) }
              : undefined
          }
        >
          {pending
            ? proofRequired
              ? "Checking checkout…"
              : "Submitting..."
            : proofRequired
              ? "Continue to payment"
              : preview
                ? "Finish simulation"
                : "Place order"}
        </Button>
      </div>
    </form>
  );
}
