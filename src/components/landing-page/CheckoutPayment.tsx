import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPeso } from "@/lib/utils";
import { type DigitalMethod, paymentLabels, type ReceivingAccount } from "@/types/order-checkout";

export type PaymentFields = {
  method: DigitalMethod | "";
  senderName: string;
  reference: string;
  amount: string;
  localTime: string;
  sendingBank: string;
  note: string;
  file?: File;
  proofId?: string;
};
export const emptyPayment: PaymentFields = {
  method: "",
  senderName: "",
  reference: "",
  amount: "",
  localTime: "",
  sendingBank: "",
  note: "",
};
export const paymentTimeZone = "Asia/Manila";
export const paymentImageTypes = ["image/jpeg", "image/png", "image/webp"];

export function CheckoutPayment({
  methods,
  total,
  customer,
  fulfillment,
  value,
  onChange,
  onFile,
  onRetry,
  onBack,
  onSubmit,
  busy,
  uploading,
  blocked,
  error,
  preview = false,
}: {
  methods: ReceivingAccount[];
  total: string;
  customer: string;
  fulfillment: string;
  value: PaymentFields;
  onChange: (value: PaymentFields) => void;
  onFile: (file?: File) => void;
  onRetry: () => void;
  onBack: () => void;
  onSubmit: () => void;
  busy: boolean;
  uploading: boolean;
  blocked: boolean;
  error?: string;
  preview?: boolean;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [image, setImage] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const account = methods.find((method) => method.method === value.method);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (!value.file) {
      setImage("");
      return;
    }
    const url = URL.createObjectURL(value.file);
    setImage(url);
    return () => URL.revokeObjectURL(url);
  }, [value.file]);
  const amountValid =
    /^\d{1,10}(?:\.\d{1,2})?$/.test(value.amount.trim()) &&
    (Number(total) === 0 || Number(value.amount) > 0);
  const paymentDate = Date.parse(`${value.localTime}+08:00`);
  const validDate = Number.isFinite(paymentDate) && paymentDate <= Date.now() + 300_000;
  const complete = Boolean(
    account &&
      value.senderName.trim() &&
      value.reference.trim() &&
      validDate &&
      amountValid &&
      value.proofId &&
      (value.method !== "BANK_TRANSFER" || value.sendingBank.trim()),
  );
  return (
    <form
      className="lp-checkout-form mt-5 space-y-4"
      aria-labelledby={id}
      onSubmit={(event) => {
        event.preventDefault();
        if (complete && !busy && !uploading && !blocked) onSubmit();
      }}
    >
      <h3
        data-lp-motion="heading"
        ref={heading}
        id={id}
        tabIndex={-1}
        className="text-lg font-semibold"
      >
        Payment details
      </h3>
      <div data-lp-motion="copy" className="lp-checkout-total rounded-xl p-4 text-sm">
        <p className="break-words">
          {customer} · {fulfillment}
        </p>
        <p className="font-bold">Order total {formatPeso(total)}</p>
      </div>
      <p className="text-sm">
        {preview
          ? "This simulation uses sample receiving details and a sample screenshot."
          : "Transfer the order total using your chosen method, then enter the details from your screenshot. The store will review your payment."}
      </p>
      <fieldset data-lp-motion="copy" disabled={busy || uploading} className="min-w-0 space-y-4">
        <div>
          <label htmlFor={id + "-method"}>Payment method</label>
          <select
            id={id + "-method"}
            className="lp-option block w-full rounded-xl border p-3"
            value={account?.method ?? ""}
            required
            onChange={(event) => {
              const method = methods.find((entry) => entry.method === event.target.value);
              setCopyStatus("");
              onChange({
                ...emptyPayment,
                method: method?.method ?? "",
                senderName: value.senderName,
              });
            }}
          >
            <option value="">Choose a payment method</option>
            {methods.map(({ method }) => (
              <option key={method} value={method}>
                {paymentLabels[method]}
              </option>
            ))}
          </select>
        </div>
        {account && (
          <>
            <div
              data-lp-motion="copy"
              className="lp-checkout-total space-y-1 rounded-xl p-4 text-sm break-words"
            >
              {account.bankName && (
                <p>
                  {account.bankName}
                  {account.branch && ` · ${account.branch}`}
                </p>
              )}
              <p>{account.accountName}</p>
              <p>{account.accountNumber}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(account.accountNumber);
                    setCopyStatus("Account number copied.");
                  } catch {
                    setCopyStatus("Select the account number above to copy it.");
                  }
                }}
              >
                Copy account number
              </Button>
              <p role="status">{copyStatus}</p>
              {account.instructions && (
                <p className="whitespace-pre-wrap">{account.instructions}</p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="min-w-0" htmlFor={id + "-senderName"}>
                Sender/account holder name
                <Input
                  id={id + "-senderName"}
                  required
                  maxLength={120}
                  value={value.senderName}
                  onChange={(e) => onChange({ ...value, senderName: e.target.value })}
                />
              </label>
              <label className="min-w-0" htmlFor={id + "-reference"}>
                Transaction/reference number
                <Input
                  id={id + "-reference"}
                  required
                  maxLength={120}
                  value={value.reference}
                  onChange={(e) => onChange({ ...value, reference: e.target.value })}
                />
              </label>
              <label className="min-w-0" htmlFor={id + "-amount"}>
                Amount paid (PHP)
                <Input
                  id={id + "-amount"}
                  required
                  inputMode="decimal"
                  maxLength={13}
                  value={value.amount}
                  onChange={(e) => onChange({ ...value, amount: e.target.value })}
                />
              </label>
              <label className="min-w-0" htmlFor={id + "-localTime"}>
                Payment date and time ({paymentTimeZone})
                <Input
                  id={id + "-localTime"}
                  className="w-full min-w-0"
                  required
                  type="datetime-local"
                  value={value.localTime}
                  onChange={(e) => onChange({ ...value, localTime: e.target.value })}
                />
              </label>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange({ ...value, senderName: customer })}
            >
              Use customer name
            </Button>
            {value.amount.trim() && !amountValid && (
              <p role="alert">Enter a valid payment amount with up to two decimal places.</p>
            )}
            {value.localTime && !validDate && (
              <p role="alert">Enter a payment date and time that has already occurred.</p>
            )}
            {amountValid && Number(value.amount) !== Number(total) && (
              <p role="status">
                Amount paid ({formatPeso(value.amount)}) differs from the order total. The store
                will review the difference.
              </p>
            )}
            {value.method === "BANK_TRANSFER" && (
              <label className="block" htmlFor={id + "-sendingBank"}>
                Sending bank
                <Input
                  id={id + "-sendingBank"}
                  required
                  maxLength={120}
                  value={value.sendingBank}
                  onChange={(e) => onChange({ ...value, sendingBank: e.target.value })}
                />
              </label>
            )}
            <label className="block">
              Payment note (optional)
              <textarea
                className="block w-full rounded-xl border p-3"
                maxLength={500}
                value={value.note}
                onChange={(e) => onChange({ ...value, note: e.target.value })}
              />
            </label>
            {preview ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => onChange({ ...value, proofId: "sample" })}
              >
                Attach sample screenshot
              </Button>
            ) : (
              <label className="block" htmlFor={id + "-screenshot"}>
                {value.file ? "Replace payment screenshot" : "Payment screenshot (required)"}
                <Input
                  id={id + "-screenshot"}
                  className="mt-1 w-full min-w-0"
                  type="file"
                  accept={paymentImageTypes.join(",")}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) onFile(file);
                  }}
                />
                <span className="text-sm">JPEG, PNG, or WebP. Up to 10 MiB.</span>
              </label>
            )}
            {image && (
              <img
                data-lp-motion="media"
                className="max-h-56 max-w-full rounded-lg object-contain"
                src={image}
                alt="Selected payment screenshot"
              />
            )}
            {value.file && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onFile()}>
                  Remove screenshot
                </Button>
                {!value.proofId && (
                  <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                    Retry upload
                  </Button>
                )}
              </div>
            )}
            <p role="status">
              {uploading
                ? "Uploading and checking screenshot…"
                : value.proofId
                  ? preview
                    ? "Sample screenshot attached."
                    : "Screenshot uploaded."
                  : ""}
            </p>
          </>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-sm font-medium">
          {error}
        </p>
      )}
      <div data-lp-motion="action" className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" disabled={busy || uploading} onClick={onBack}>
          Back to customer details
        </Button>
        <Button type="submit" disabled={!complete || busy || uploading || blocked}>
          {busy ? "Submitting…" : preview ? "Finish simulation" : "Place order"}
        </Button>
      </div>
    </form>
  );
}
