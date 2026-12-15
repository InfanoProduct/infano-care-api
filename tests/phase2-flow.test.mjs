import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import * as policy from '../src/modules/family/policy.ts';

// Exercise the real handlers with in-memory persistence and no external connections.
const require = createRequire(import.meta.url);
function load(name, mocks) {
  const source = readFileSync(new URL('../src/modules/'+name+'.ts',import.meta.url),'utf8');
  const result = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  const exports = {};
  const resolve = id => {
    if (id === 'express' || id === 'node:crypto') return require(id);
    if (!(id in mocks)) throw new Error('Unexpected dependency '+id);
    return mocks[id];
  };
  new Function('require','exports',result.outputText)(resolve,exports);
  return exports;
}

test('verification, duplicate consent, profile binding, gift scope and learner revocation',async()=>{
  const user = {id:'parent',role:'PARENT',accountStatus:'PENDING_SETUP',phone:'synthetic',email:null,
    parentConsent:true, familyAuthority:null, isTestNumber:false};
  const events = [], learners = [], sessions = new Map();
  const prisma = {
    $transaction: fn=>fn(prisma), $queryRaw:async()=>[],
    user:{findUniqueOrThrow:async()=>user, update:async({data})=>Object.assign(user,data)},
    familyAuthority:{
      upsert:async({create})=>{user.familyAuthority=create;},
      update:async({data})=>Object.assign(user.familyAuthority,data)
    },
    familyConsentEvent:{create:async({data})=>events.push(data),createMany:async({data})=>events.push(...data)},
    learnerProfile:{
      count:async()=>learners.length, findMany:async()=>learners,
      create:async({data})=>{const item={...data,id:'first'};learners.push(item);return item;},
      findFirst:async({where})=>learners.find(l=>l.id===where.id && l.parentId===where.parentId)
    }
  };
  const redis = {
    get:async key=>sessions.get(key),
    multi(){return this;},del(key){sessions.delete(key);return this;},
    setex(key,seconds,value){assert.equal(seconds,1800);sessions.set(key,value);return this;},exec:async()=>[]
  };
  let unlocked = false;
  const mocks = {
    "../../common/middleware/family-audit.js":{auditFamilyRequest:()=>{}},
    './policy.js':{...policy,provider:address=>policy.provider(address,{NODE_ENV:'test',FAMILY_VERIFICATION_PROVIDER:'local-test'})},
    '../../db/client.js':{prisma},'../../db/redis.js':{redis},
    '../../common/middleware/errorHandler.js':{AppError:Error},
    '../../common/middleware/requireAuth.js':{requireAuth:()=>{}},
    '../../common/middleware/parentAccess.js':{requireParentAccess:()=>{},getParentAccess:async()=>({unlocked}),revokeParentAccess:async()=>{}},
    '../auth/auth.service.js':{}
  };
  const family = load('family/family',mocks);
  const {OnboardingService} = load('onboarding/onboarding.service',{...mocks,'../family/family.js':family});
  const req = {userId:user.id,authSessionId:'sid',headers:{},socket:{remoteAddress:'::1'},params:{},query:{},body:{}};
  let response;
  const res = {locals:{},set(){return this;},json:value=>{response=value;},status(){return this;}};
  async function invoke(path,body) {
    req.body=body;
    await family.default.stack.find(layer=>layer.route?.path===path).route.stack.at(-1).handle(req,res);
  }
  const create = ()=>OnboardingService.saveDaughterProfile(req,user.id,{name:'Demo',age:'9-11'});
  await assert.rejects(invoke('/verify',{proof:'simulate-pass'}), /Adult verification unavailable/);
  assert.equal(user.familyAuthority,null);
  user.isTestNumber=true;
  await assert.rejects(invoke('/verify',{proof:'simulate-fail'}));
  await assert.rejects(create());
  assert.equal(learners.length,0);
  await invoke('/verify',{proof:'simulate-pass'});
  await assert.rejects(create());
  req.body={locale:'hi',version:policy.version,service:true,child:true,guardian:true,
    whatsappOrders:false,emailMarketing:false,whatsappMarketing:false};
  await family.grantConsent(req);
  await family.grantConsent(req);
  assert.equal(events.filter(e=>e.purpose==='child').length,1);
  await create();
  await assert.rejects(create());
  assert.deepEqual(user.familyAuthority.learnerIds,['first']);
  assert.equal(events.at(-1).reference,user.familyAuthority.grantId);
  user.accountStatus='ACTIVE';
  user.parentPin='synthetic';
  req.path='/gift-codes/redeem';
  req.body={childId:'other'};
  await assert.rejects(family.requireFamily(req,res,assert.fail));
  await invoke('/enter',{learnerId:'first'});
  assert.ok(response.needsPin);
  unlocked=true;
  await invoke('/enter',{learnerId:'first'});
  assert.ok(response.unlocked);
  req.params.learnerId='first';
  let passed=false;
  await family.requireLearner(req,res,()=>{passed=true;});
  assert.ok(passed);
  req.params.learnerId='other';
  await assert.rejects(family.requireLearner(req,res,assert.fail));
  await invoke('/consent',{});
  req.params.learnerId='first';
  await assert.rejects(family.requireLearner(req,res,assert.fail));
  assert.equal(user.parentConsent,false);
  assert.equal(events.at(-1).action,'withdraw');
});
