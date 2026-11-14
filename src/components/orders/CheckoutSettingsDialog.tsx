import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ApiError, api, sessionUserStore } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { canAccess } from "@/lib/permissions";
import {
  type CheckoutSettings,
  digitalMethods,
  paymentLabels,
  type ReceivingAccount,
} from "@/types/order-checkout";

type Method = CheckoutSettings["methods"][number];
export function CheckoutSettingsDialog({ onClose }: { onClose: () => void }) {
  const fieldPrefix = useId();
  const client = useQueryClient();
  const user = sessionUserStore.get();
  const canEdit = canAccess(user, "orders", "edit");
  const key = ["order-checkout-settings", user?.id];
  const settings = useQuery({
    queryKey: key,
    queryFn: () => api<CheckoutSettings>("/orders/checkout-settings"),
  });
  const [draft, setDraft] = useState<CheckoutSettings>();
  const [issue, setIssue] = useState("");
  const value = draft ?? settings.data;
  const methods: Method[] = digitalMethods.map(
    (method) =>
      value?.methods.find((item) => item.method === method) ?? {
        method,
        enabled: false,
        accountName: "",
        accountNumber: "",
        bankName: "",
        branch: "",
        instructions: "",
      },
  );
  const save = useMutation({
    mutationFn: (input: CheckoutSettings) =>
      api<CheckoutSettings>("/orders/checkout-settings", {
        method: "PATCH",
        body: JSON.stringify({
          requirePaymentProof: input.requirePaymentProof,
          requireCustomerEmail: input.requireCustomerEmail,
          methods: input.methods,
          expectedRevision: input.revision,
        }),
      }),
    onSuccess: (result) => {
      client.setQueryData(key, result);
      void client.invalidateQueries({ queryKey: ["landing-page-builder"] });
      void client.invalidateQueries({ queryKey: ["public-landing-page"] });
      onClose();
    },
  });
  const update = (next: Method) => {
    if (!value) return;
    setIssue("");
    setDraft({
      ...value,
      methods: methods.map((method) => (method.method === next.method ? next : method)),
    });
  };
  const conflict =
    save.error instanceof ApiError && save.error.code === "CHECKOUT_SETTINGS_CHANGED";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
        <DialogTitle>Checkout settings</DialogTitle>
        <DialogDescription>
          Set how customers pay when ordering from your landing pages.
        </DialogDescription>
        {settings.isPending && <p role="status">Loading checkout settings…</p>}
        {settings.isError && (
          <p role="alert">
            {settings.error.message} <Button onClick={() => void settings.refetch()}>Retry</Button>
          </p>
        )}
        {value && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canEdit || save.isPending || conflict) return;
              if (value.requirePaymentProof && !methods.some((method) => method.enabled)) {
                setIssue("Enable at least one payment method.");
                return;
              }
              const incomplete = methods.find(
                (method) =>
                  method.enabled &&
                  (!method.accountName.trim() ||
                    !method.accountNumber.trim() ||
                    (method.method === "BANK_TRANSFER" && !method.bankName.trim())),
              );
              if (incomplete) {
                setIssue(`Complete the receiving details for ${paymentLabels[incomplete.method]}.`);
                return;
              }
              save.mutate({ ...value, methods });
            }}
          >
            <fieldset disabled={!canEdit || save.isPending} className="min-w-0 space-y-4">
              <label className="flex items-start gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={value.requireCustomerEmail ?? false}
                  onChange={(event) =>
                    setDraft({ ...value, requireCustomerEmail: event.target.checked })
                  }
                />
                Require customer email before ordering
              </label>
              <label className="flex items-start gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={value.requirePaymentProof}
                  onChange={(event) => {
                    setIssue("");
                    setDraft({ ...value, requirePaymentProof: event.target.checked });
                  }}
                />
                Require payment details and screenshot before order submission
              </label>
              <p className="text-sm">
                When enabled, the receiving details below are visible to visitors on order-enabled
                landing pages. Staff review the payment proof in Customer Orders.
              </p>
              {methods.map((method) => (
                <fieldset key={method.method} className="min-w-0 space-y-2 rounded-xl border p-3">
                  <legend className="px-1 font-semibold">{paymentLabels[method.method]}</legend>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={method.enabled}
                      onChange={(event) => update({ ...method, enabled: event.target.checked })}
                    />{" "}
                    Enable {paymentLabels[method.method]}
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ["accountName", "Account name", 120, true],
                        [
                          "accountNumber",
                          method.method === "BANK_TRANSFER"
                            ? "Account number"
                            : "Receiving mobile or account number",
                          64,
                          true,
                        ],
                        ...(method.method === "BANK_TRANSFER"
                          ? [
                              ["bankName", "Bank name", 120, true],
                              ["branch", "Branch (optional)", 120, false],
                            ]
                          : []),
                      ] as [keyof Omit<ReceivingAccount, "method">, string, number, boolean][]
                    ).map(([field, name, max, required]) => (
                      <label
                        key={field}
                        className="min-w-0"
                        htmlFor={`${fieldPrefix}-${method.method}-${field}`}
                      >
                        {name}
                        <Input
                          id={`${fieldPrefix}-${method.method}-${field}`}
                          required={method.enabled && required}
                          maxLength={max}
                          value={method[field]}
                          onChange={(event) => update({ ...method, [field]: event.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <label className="block">
                    Instructions (optional)
                    <textarea
                      className="block min-h-16 w-full rounded-lg border p-2"
                      maxLength={1000}
                      value={method.instructions}
                      onChange={(event) => update({ ...method, instructions: event.target.value })}
                    />
                  </label>
                </fieldset>
              ))}
            </fieldset>
            {issue && <p role="alert">{issue}</p>}
            {save.error && <p role="alert">{save.error.message}</p>}
            {conflict && settings.data && (
              <div className="space-y-2 rounded-xl border p-3">
                <p className="text-sm">
                  Reload the saved settings to compare them with your draft.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={settings.isFetching}
                  onClick={() => void settings.refetch()}
                >
                  Reload saved settings
                </Button>
                {settings.data.revision !== value.revision && (
                  <>
                    <p className="text-sm">
                      Current setting is {settings.data.requirePaymentProof ? "on" : "off"}.{" "}
                      {settings.data.methods
                        .filter((method) => method.enabled)
                        .map((method) => paymentLabels[method.method])
                        .join(", ") || "No methods enabled"}
                      .
                    </p>
                    <p className="text-sm">
                      Customer email is currently{" "}
                      {settings.data.requireCustomerEmail ? "required" : "optional"}.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setDraft(undefined);
                          save.reset();
                        }}
                      >
                        Use saved settings
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setDraft({ ...value, revision: settings.data.revision });
                          save.reset();
                        }}
                      >
                        Keep my draft
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
                {canEdit ? "Cancel" : "Close"}
              </Button>
              {canEdit && (
                <Button type="submit" disabled={save.isPending || conflict}>
                  {save.isPending ? "Saving…" : "Save checkout settings"}
                </Button>
              )}
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
