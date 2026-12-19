import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoPlaces,evaluatePlaces,emptySummary } from '@fuzl/planning';
import type { ChatVenueResults } from '@fuzl/planning';
import { costLabel,fitReason,shortAddress,visibleChecks,whenLabel,sharedWhenLabel } from './venue-presentation';
const query={area:'Boston, MA',radiusKm:10,category:'any' as const,date:'2026-12-26',start:'13:00',end:'14:00',timeZone:'America/New_York'};
const found=demoPlaces(query,'2026-12-18T20:00:00Z');if(!('candidates' in found))throw Error('Expected exact fixture area');
const ranked=evaluatePlaces(found.candidates,found.area,query,emptySummary()).ranked;if(!ranked?.length)throw Error('Expected ranked fixture');
const item=ranked[0];
const comparison:ChatVenueResults={kind:'venues',area:found.area,query,timeZone:'America/New_York',found:3,options:[item]};
test('card prices preserve zero, unknown currency, admission versus total and group versus individual cost',()=>{
  const withPrice=(amount:number|null,currency:string|null,coverage:'total'|'admission-only'|'unknown',basis:'per-person'|'group'|'unknown'='per-person')=>({...item,candidate:{...item.candidate,price:{amount,currency,coverage,basis}}});
  assert.equal(costLabel(withPrice(null,null,'unknown')),'Cost unknown');
  assert.equal(costLabel(withPrice(0,'USD','total')),'$0/person');
  assert.equal(costLabel(withPrice(18,'USD','admission-only')),'$18 admission · other costs unknown');
  assert.match(costLabel(withPrice(20,null,'total')),/20.*confirm currency/);
  assert.match(costLabel(withPrice(18,'EUR','unknown')),/18.*total not verified/);
  assert.match(costLabel(withPrice(60,'USD','total','group')),/for the group.*per-person cost unknown/);
});
test('compact warnings preserve failed firm checks and unresolved hours without claiming verified suitability',()=>{
  const warning=visibleChecks({...item,checks:[{kind:'budget',status:'does-not-fit',detail:'Synthetic limit must remain private.'},{kind:'timing',status:'needs-checking',detail:'Hours are not verified.'},{kind:'booking',status:'needs-checking',detail:'Unknown booking.'}]});
  assert.deepEqual(warning,['Exceeds a firm spending limit','Hours for this date not verified','Booking availability not verified']);assert.ok(!warning.join().includes('Synthetic limit'));
  assert.equal(shortAddress({...item,effectiveAddress:null,candidate:{...item.candidate,name:'Branch',address:'Branch, 1 Main St, Boston, MA, US'}}),'1 Main St, Boston');
  assert.doesNotMatch(fitReason({...item,reason:'Matches the activity and search area.'}),/Matches the activity/);
});
test('shared timing preserves the explicit window and differing venue-local times stay distinguishable',()=>{
  assert.match(sharedWhenLabel({...comparison,options:[]}),/Dec 26.*1:00 PM–2:00 PM.*Eastern/);
  assert.match(whenLabel(item,comparison),/Dec 26.*1:00 PM–2:00 PM.*Eastern/);
  const local={...item,effectiveAddress:item.candidate.address,candidate:{...item.candidate,timeZone:'America/Chicago'},checks:[]};
  assert.match(whenLabel(local,comparison),/12:00 PM–1:00 PM.*Central/);
});
