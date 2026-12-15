import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { authenticSignature, matchesCapture } from "../src/modules/shop/payment-integrity.ts";

test("authenticates original webhook bytes and requires a configured secret", () => {
  const body = Buffer.from('{ "event": "payment.captured", "title": "é" }\n','utf8');
  const secret = "synthetic-webhook-key";
  const signature = createHmac("sha256",secret).update(body).digest("hex");
  assert.equal(authenticSignature(secret,body,signature),true);
  for (const input of [Buffer.from(JSON.stringify(JSON.parse(body))),Buffer.from(body.toString().trim())]) {
    assert.equal(authenticSignature(secret,input,signature),false);
  }
  for (const missing of [undefined,""," "]) {
    assert.equal(authenticSignature(missing,body,signature),false);
  }
  assert.equal(authenticSignature(secret,body,"invalid"),false);
});

test("only a matching captured and unrefunded payment can activate the order", () => {
  const order = {orderId:"order",paymentId:"payment",amount:49900,currency:"INR"};
  const valid = {id:"payment",order_id:"order",amount:49900,currency:"INR",captured:true,status:"captured",amount_refunded:0};
  assert.equal(matchesCapture(valid,order),true);
  for (const change of [
    {id:"other"},{order_id:"other"},{amount:49899},{currency:"USD"},
    {captured:false},{status:"authorized"},{status:"failed"},{amount_refunded:1},
  ]) {
    assert.equal(matchesCapture({...valid,...change},order),false);
  }
});
