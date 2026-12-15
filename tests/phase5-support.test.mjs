import {readFileSync} from "node:fs";
import ts from "typescript";
import * as family from "../src/modules/family/policy.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {issueTrackingKey,verifiesTrackingKey,supportDeadlines,supportRequestType} from "../src/modules/support/workflow.ts";

test("status lookup requires the issued key and does not accept older unverified references",()=>{
  const first=issueTrackingKey();
  const second=issueTrackingKey();
  assert.notEqual(first.statusKey,second.statusKey);
  assert.notEqual(first.statusKey,first.trackingHash);
  assert.equal(verifiesTrackingKey(first.statusKey,first.trackingHash),true);
  for(const key of [second.statusKey,first.trackingHash,"family@example.test","TKT-old"]) {
    assert.equal(verifiesTrackingKey(key,first.trackingHash),false);
  }
  assert.equal(verifiesTrackingKey(first.statusKey,null),false);
});

test("routes safeguarding and applies separate calendar-month and privacy deadlines",()=>{
  assert.equal(supportRequestType("GRIEVANCE_SAFETY"),"SAFETY");
  assert.equal(supportRequestType("GENERAL","PARENT_CONCERN"),"SAFETY");
  assert.equal(supportRequestType("GRIEVANCE_DATA"),"PRIVACY");
  assert.equal(supportRequestType("GENERAL","REFUND"),"CONSUMER");
  const now=new Date("2027-01-31T10:00:00Z");
  assert.equal(supportDeadlines("CONSUMER",now).acknowledgeDueAt.toISOString(),"2027-02-02T10:00:00.000Z");
  assert.equal(supportDeadlines("CONSUMER",now).resolutionDueAt.toISOString(),"2027-02-28T10:00:00.000Z");
  assert.equal(supportDeadlines("PRIVACY",now).resolutionDueAt.toISOString(),"2027-02-07T10:00:00.000Z");
  assert.equal(supportDeadlines("PRIVACY",now).outerDueAt.toISOString(),"2027-05-01T10:00:00.000Z");
  assert.equal(supportDeadlines("SAFETY",now).acknowledgeDueAt.toISOString(),"2027-01-31T14:00:00.000Z");
});

test("queued optional messages recheck preference, suppression and verified parent contact",()=>{
  const source = readFileSync(new URL("../src/modules/support/message-policy.ts",import.meta.url),"utf8");
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const helpers={};
  new Function("require","exports",code)(()=>family,helpers);
  const now=new Date("2026-12-15T08:00:00Z");
  const account={id:"fixture",email:null,phone:"+910000000000",role:"PARENT",accountStatus:"ACTIVE",parentConsent:true,notifyOrderUpdates:true};
  const authority={provider:"synthetic-approved",verifiedAt:new Date(now-2000),expiresAt:new Date(now.getTime()+2000),
    binding:family.binding(account),version:family.version,grantId:"fixture-grant",choices:{whatsappOrders:true}};
  const eligible={...account,familyAuthority:authority};
  const allowed=(user,suppressed=false,provider="synthetic-approved")=>helpers.maySendOrderWhatsApp(user,provider,suppressed,now);
  assert.equal(allowed(eligible),true);
  assert.equal(allowed(eligible,true),false);
  assert.equal(allowed({...eligible,parentConsent:false}),false);
  assert.equal(allowed({...eligible,notifyOrderUpdates:false}),false);
  assert.equal(allowed({...eligible,phone:"+910000000001"}),false);
  assert.equal(allowed({...eligible,familyAuthority:{...authority,expiresAt:now}}),false);
  assert.equal(allowed({...eligible,familyAuthority:{...authority,provider:"local-test"}},false,"local-test"),false);
});
