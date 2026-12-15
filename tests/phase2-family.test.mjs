import { test } from "node:test";
import assert from "node:assert/strict";
import { provider, binding, evaluate, validChoices, version, notices } from "../src/modules/family/policy.ts";

const env = { NODE_ENV:"test", FAMILY_VERIFICATION_PROVIDER:"local-test" };
const adapter = provider("::1",env);
const user = {id:"parent",phone:"synthetic",email:null,role:"PARENT",parentConsent:true};
const record = {userId:user.id,provider:"local-test",...await adapter.verify(binding(user),"simulate-pass"),
  version,grantId:"grant",learnerIds:["first"]};

test("test verification requires explicit environment, adapter and loopback",()=>{
  assert.equal(provider("::1",{}),null);
  assert.equal(provider("127.0.0.1",{...env,NODE_ENV:"production"}),null);
  assert.equal(provider("192.0.2.1",env),null);
  assert.equal(provider("::1",{NODE_ENV:"development"}),null);
  assert.equal(evaluate(user,record,null).granted,false);
});

test("simulator rejects failure and client assertions",async()=>{
  for (const proof of ["simulate-fail",true,{verified:true},null])
    assert.equal(await adapter.verify(binding(user),proof),null);
});

test("requires independent current choices but allows refusing every optional purpose",()=>{
  const input = {locale:"hi",version,service:true,guardian:true,child:true,
    whatsappMarketing:false,whatsappOrders:false,emailMarketing:false};
  assert.deepEqual(Object.keys(notices.en),Object.keys(notices.hi));
  assert.ok(validChoices(input));
  for (const key of Object.keys(input)) assert.ok(!validChoices({...input,[key]:undefined}));
  for (const key of ["service","guardian","child"]) assert.ok(!validChoices({...input,[key]:false}));
  assert.ok(!validChoices({...input,version:"old"}));
});

test("legacy flag, missing, withdrawn, expired and wrong-scope authority fail closed",()=>{
  assert.ok(evaluate(user,record,adapter,"first").granted);
  assert.ok(!evaluate(user,record,adapter,"sibling").granted);
  assert.ok(!evaluate(user,null,adapter).granted);
  for (const patch of [{grantId:null},{userId:"other"},{version:"old"},{expiresAt:new Date(0)},
    {provider:"other"},{verifiedAt:new Date(Date.now()+10000)}])
    assert.ok(!evaluate(user,{...record,...patch},adapter).granted);
  for (const patch of [{id:"other"},{role:"TEEN"},{parentConsent:false},{phone:"changed"},{email:"changed"}])
    assert.ok(!evaluate({...user,...patch},record,adapter).granted);
});
