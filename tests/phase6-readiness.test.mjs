import { readFileSync } from "node:fs";
import ts from "typescript";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createOriginPolicy,bodyLimit,isHealthPath } from "../src/config/request-policy.ts";
import { publicAssetRequest,publicFilename,rasterExtension } from "../src/common/utils/public-file-policy.ts";
import { logMetadata } from "../src/config/log-metadata.ts";

test("browser origins use exact HTTPS matches in production",()=>{
  const production=createOriginPolicy(["https://shop.example.test"],false);
  assert.equal(production("https://shop.example.test"),true);
  assert.equal(production(undefined),true);
  assert.equal(production("https://shop.example.test:444"),false);
  assert.equal(production("https://other.example.test"),false);
  assert.equal(production("null"),false);
  assert.throws(()=>createOriginPolicy(["http://shop.example.test"],false),/HTTPS/);
  assert.equal(createOriginPolicy([],true)("http://localhost:3000"),true);
});

test("only the bulk school endpoint has a larger JSON budget",()=>{
  assert.equal(bodyLimit("/api/shop/orders"),"128kb");
  assert.equal(bodyLimit("/api/school/sample/students/import"),"2mb");
  assert.equal(bodyLimit("/api/school/sample/wellness-insights"),"128kb");
  assert.ok(isHealthPath("/ready"));
  assert.ok(!isHealthPath("/api/shop/orders"));
});

test("public asset policy permits published images and rejects private collections",()=>{
  assert.deepEqual(publicAssetRequest("/assets/catalog%20cover.webp"),{folder:"assets",filename:"catalog cover.webp"});
  assert.deepEqual(publicAssetRequest("/tracker/stories/basics.png"),{folder:"tracker/stories",filename:"basics.png"});
  assert.equal(publicAssetRequest("/chat/sample.wav"),null);
  assert.equal(publicAssetRequest("/peerline/sample.png"),null);
  assert.equal(publicAssetRequest("/avatars/sample.png"),null);
  assert.equal(publicAssetRequest("/draft.webp"),null);
  assert.equal(publicFilename("diagram.svg"),false);
  assert.equal(rasterExtension("image/webp"),".webp");
  assert.equal(rasterExtension("application/pdf"),null);
});

test("family audit keeps scoped references and omits request content",()=>{
  const actorReference="a".repeat(64);
  assert.deepEqual(logMetadata({
    auditEvent:"family-access",auditPurpose:"learner-content",auditOutcome:"allowed",
    actorReference,status:200,subjectReference:"raw-identifier",content:"sensitive-marker",
    headers:{authorization:"private-token"},requestBody:{dob:"private-field"},
  }),{status:200,auditEvent:"family-access",actorReference,auditPurpose:"learner-content",auditOutcome:"allowed"});
});

test("a session is denied after logout or an account suspension",async()=>{
  const source=readFileSync(new URL("../src/common/middleware/requireAuth.ts",import.meta.url),"utf8");
  const script=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  let revoked=false;
  let status="ACTIVE";
  const dependencies={
    jsonwebtoken:{verify:()=>({sub:"staff-fixture",sid:"session-fixture",exp:Math.floor(Date.now()/1000)+1000})},
    "../../config/env.js":{env:{JWT_ACCESS_SECRET:"synthetic"}},
    "../../db/client.js":{prisma:{user:{findUnique:async()=>({id:"staff-fixture",accountStatus:status})}}},
    "../../db/redis.js":{redis:{get:async()=>revoked?"1":null}},
    "./errorHandler.js":{AppError:Error},
  };
  const handlers={};
  new Function("require","exports",script)(id=>dependencies[id],handlers);
  assert.equal((await handlers.verifyActiveAccount("synthetic")).user.id,"staff-fixture");
  revoked=true;
  await assert.rejects(handlers.verifyActiveAccount("synthetic"),/Session revoked/);
  revoked=false; status="SUSPENDED";
  await assert.rejects(handlers.verifyActiveAccount("synthetic"),/Account unavailable/);
});
