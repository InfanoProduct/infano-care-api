import { createHmac, timingSafeEqual } from "node:crypto";

export function authenticSignature(secret: string | undefined, bytes: Buffer | string, signature: string) {
  if (!secret?.trim() || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(bytes).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

type RazorpayPayment = {
  id?: string;
  order_id?: string | null;
  amount?: number | string;
  currency?: string;
  status?: string;
  captured?: boolean;
  amount_refunded?: number;
};

export function matchesCapture(
  payment: RazorpayPayment,
  expected: { orderId: string; paymentId: string; amount: number; currency: string }
) {
  return payment.id === expected.paymentId &&
    payment.order_id === expected.orderId &&
    payment.status === "captured" &&
    payment.captured === true &&
    payment.amount_refunded === 0 &&
    Number.isSafeInteger(expected.amount) && expected.amount > 0 &&
    payment.amount === expected.amount &&
    payment.currency === expected.currency;
}
