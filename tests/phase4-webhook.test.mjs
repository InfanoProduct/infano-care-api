import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";
import * as integrity from "../src/modules/shop/payment-integrity.ts";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/modules/shop/shop.service.ts",import.meta.url),"utf8");
const compiled = ts.transpileModule(source,{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},
}).outputText;

test("shop ignores failed attempts and completes a signed capture only once", async () => {
  const secret = "synthetic";
  const order = {
    id:"order",razorpayOrderId:"provider-order",paymentStatus:"PENDING",
    orderStatus:"PLACED",paymentMethod:"ONLINE",totalAmount:499,currency:"INR",
    items:[],guestEmail:"synthetic@example.test",
  };
  let dispatches = 0;
  let captured = false;
  let writes = 0;
  const db = {
    order:{
      findUnique:async()=>order,
      update:async({data})=>{writes++;Object.assign(order,data);return order;},
    },
    $queryRaw:async()=>[],
    $executeRaw:async()=>{dispatches++;},
    $transaction:async fn=>fn(db),
  };
  const mocks = {
    "crypto":require("node:crypto"),
    "uuid":{v4:randomUUID},
    "razorpay":class { payments={fetch:async()=>({
      id:"payment",order_id:"provider-order",status:captured?"captured":"authorized",
      captured,amount:49900,currency:"INR",amount_refunded:0,
    })}; },
    "../../db/client.js":{prisma:db},
    "../../config/env.js":{env:{RAZORPAY_KEY_ID:"synthetic",RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:secret}},
    "../../common/middleware/errorHandler.js":{AppError:Error},
    "./payment-integrity.js":integrity,
    "@prisma/client":require("@prisma/client"),
  };
  const exports = {};
  new Function("require","exports",compiled)(id=>mocks[id] ?? {},exports);
  const shop = exports.ShopService;
  const event = type=>Buffer.from(JSON.stringify({
    event:type,payload:{payment:{entity:{id:"payment",order_id:"provider-order"}}},
  }));
  const sign = bytes=>createHmac("sha256",secret).update(bytes).digest("hex");
  await assert.rejects(shop.handleWebhook(event("payment.captured"),"wrong"),/Invalid webhook signature/);
  await shop.handleWebhook(event("payment.failed"),sign(event("payment.failed")));
  assert.equal(writes,0);
  await assert.rejects(shop.handleWebhook(event("payment.captured"),sign(event("payment.captured"))),/Capture is pending/);
  assert.equal(writes,0);
  captured = true;
  await shop.handleWebhook(event("payment.captured"),sign(event("payment.captured")));
  await shop.handleWebhook(event("payment.captured"),sign(event("payment.captured")));
  await shop.handleWebhook(event("payment.failed"),sign(event("payment.failed")));
  assert.equal(order.paymentStatus,"COMPLETED");
  assert.equal(writes,1);
  assert.equal(dispatches,1);
});
