export const paymentLabels = {
  PAY_ON_PICKUP: "Pay on pickup",
  CASH_ON_DELIVERY: "Cash on delivery",
  GCASH: "GCash",
  PAYMAYA: "PayMaya",
  BANK_TRANSFER: "Bank transfer",
} as const;

export type DigitalMethod = "GCASH" | "PAYMAYA" | "BANK_TRANSFER";
export const digitalMethods: DigitalMethod[] = ["GCASH", "PAYMAYA", "BANK_TRANSFER"];
export type PaymentMethod = keyof typeof paymentLabels;
export type ReceivingAccount = {
  method: DigitalMethod;
  accountName: string;
  accountNumber: string;
  bankName: string;
  branch: string;
  instructions: string;
};
export type CheckoutSettings = {
  requirePaymentProof: boolean;
  requireCustomerEmail: boolean;
  revision: number;
  methods: (ReceivingAccount & { enabled: boolean })[];
};
export type CheckoutPolicy = {
  requirePaymentProof: boolean;
  requireCustomerEmail: boolean;
  revision: number;
  methods: ReceivingAccount[];
};
export type BuilderCheckoutPolicy = {
  requirePaymentProof: boolean;
  requireCustomerEmail: boolean;
  methods: DigitalMethod[];
};
export const defaultCheckoutPolicy: CheckoutPolicy = {
  requirePaymentProof: false,
  requireCustomerEmail: false,
  revision: 0,
  methods: [],
};
export type PreparedCheckout = {
  subtotal: string;
  deliveryFee: string;
  total: string;
  policy: CheckoutPolicy;
  capability: string | null;
};
