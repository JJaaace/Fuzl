import assert from 'node:assert/strict';
import { test } from 'node:test';
import { personalRouteInputSchema } from '@fuzl/planning';
import { GeoapifyProvider } from '../places/provider.js';

const targets=[{lat:42.36,lon:-71.06},{lat:42.37,lon:-71.05}];
const signal=new AbortController().signal;
const matrix={sources_to_targets:[[{source_index:0,target_index:1,time:null,distance:null},{source_index:0,target_index:0,time:590,distance:2200}]]};
test('device snapshot goes directly to one matrix with the selected mode; null routes and actual distances survive',async()=>{
  let calls=0;
  const provider=new GeoapifyProvider('synthetic-fixture-key',async(input,init)=>{
    calls++;assert.equal(new URL(String(input)).pathname,'/v1/routematrix');
    assert.deepEqual(JSON.parse(String(init?.body)),{mode:'walk',sources:[{location:[-71.112345,42.412345]}],targets:targets.map(point=>({location:[point.lon,point.lat]}))});
    return Response.json(matrix);
  });
  const result=await provider.personalRoutes({kind:'location',lat:42.412345,lon:-71.112345,accuracy:1500},targets,signal,'walk');
  assert.deepEqual(result,{kind:'routes',values:[{minutes:10,meters:2200},{minutes:null,meters:null}],approximate:true});
  assert.equal(calls,1);
  await assert.rejects(provider.personalRoutes({kind:'location',lat:42.4,lon:-71.1,accuracy:15000},targets,signal,'drive'),{code:'route_accuracy'});
  assert.equal(calls,1,'Low accuracy stops before provider calls');
});
test('neighborhood/address geocoding is private and bounded; the member must confirm a specific result',async()=>{
  let calls=0,matrices=0;
  const provider=new GeoapifyProvider('synthetic-fixture-key',async(input,init)=>{
    calls++;const url=new URL(String(input));
    if(url.pathname.includes('geocode')){
      assert.equal(url.searchParams.get('text'),'Downtown');assert.equal(url.searchParams.get('limit'),'5');
      return Response.json({results:[
        {formatted:'Synthetic Downtown, Boston, MA',lat:42.35,lon:-71.05,country_code:'us',result_type:'suburb'},
        {formatted:'Synthetic Downtown, Brookline, MA',lat:42.33,lon:-71.12,country_code:'us',result_type:'city'},
      ]});
    }
    matrices++;assert.deepEqual(JSON.parse(String(init?.body)).sources,[{location:[-71.12,42.33]}]);return Response.json(matrix);
  });
  const choice=await provider.personalRoutes({kind:'area',text:'Downtown'},targets,signal,'bicycle');
  assert.equal(choice.kind,'choose-origin');if(choice.kind!=='choose-origin')throw Error('Missing choices');
  assert.equal(matrices,0);assert.equal(choice.choices.length,2);
  assert.ok(choice.choices.every(row=>/^[a-f0-9]{64}$/.test(row.id)&&!('lat' in row)&&!('lon' in row)));
  const resolved=await provider.personalRoutes({kind:'area',text:'Downtown'},targets,signal,'bicycle',choice.choices[1].id);
  assert.equal(resolved.kind,'routes');assert.equal(calls,3);assert.equal(matrices,1);
  await assert.rejects(provider.personalRoutes({kind:'address',text:'Downtown'},targets,signal,'drive','0'.repeat(64)),{code:'route_origin_changed'});
  assert.equal(matrices,1,'A stale match never routes to an arbitrary city');
});
test('missing match, malformed matrix and quota failures never substitute an estimate or retry',async()=>{
  let calls=0;
  const empty=new GeoapifyProvider('synthetic-fixture-key',async()=>{calls++;return Response.json({results:[]});});
  await assert.rejects(empty.personalRoutes({kind:'area',text:'Synthetic missing'},targets,signal,'drive'),{code:'route_origin_missing'});
  assert.equal(calls,1);
  const bad=new GeoapifyProvider('synthetic-fixture-key',async()=>Response.json({sources_to_targets:[[{source_index:0,target_index:0,time:500},{source_index:0,target_index:0,time:100}]]}));
  await assert.rejects(bad.personalRoutes({kind:'location',lat:42,lon:-71,accuracy:20},targets,signal,'drive'),{code:'places_invalid_response'});
  calls=0;const quota=new GeoapifyProvider('synthetic-fixture-key',async()=>{calls++;return new Response('',{status:429});});
  await assert.rejects(quota.personalRoutes({kind:'location',lat:42,lon:-71,accuracy:20},targets,signal,'drive'),{code:'places_quota'});
  assert.equal(calls,1);
});
test('personal route contract rejects injected member identities, tracking fields and malformed origins',()=>{
  const input={submissionId:crypto.randomUUID(),previousId:null,origin:{kind:'zip',text:'02108'},mode:'drive'};
  assert.equal(personalRouteInputSchema.safeParse(input).success,true);
  for(const patch of [{memberId:crypto.randomUUID()},{watch:true},{origin:{kind:'location',lat:Infinity,lon:0,accuracy:1}},{origin:{kind:'zip',text:'2108'}},{origin:{kind:'area',text:'bad\norigin'}}]){
    assert.equal(personalRouteInputSchema.safeParse({...input,...patch}).success,false);
  }
});

test('routing uses effective venue geometry and never carries old coordinates into a corrected address',async()=>{
  const {demoPlaces,demoPlaceQuery,demoPlaceSummary,evaluatePlaces,chatVenueSearchSchema,initialEvidence}=await import('@fuzl/planning');
  const {venueRouteTargets}=await import('./venues.js');
  const query=chatVenueSearchSchema.parse(demoPlaceQuery),found=demoPlaces(query,'2026-12-18T00:00:00.000Z');
  if('choices' in found)throw Error('Missing place fixtures');
  const options=evaluatePlaces(found.candidates,found.area,query,demoPlaceSummary()).ranked?.slice(0,3)??[];
  const comparison={kind:'venues' as const,query,options,area:found.area,timeZone:'America/New_York',found:options.length};
  assert.ok(venueRouteTargets(comparison).length);
  const first=options[0];assert.ok(first);
  const candidate=structuredClone(first.candidate),evidence=initialEvidence(candidate);
  const original=evidence.claims.find(claim=>claim.field==='address');assert.ok(original&&original.field==='address');
  evidence.claims.push({...original,id:'confirmed-correction',value:{...original.value,address:'Synthetic corrected meeting point',lat:null,lon:null}});
  evidence.selected.address='confirmed-correction';candidate.evidence=evidence;
  assert.deepEqual(venueRouteTargets({...comparison,options:[{...first,candidate}]}),[]);
  evidence.claims[evidence.claims.length-1]={...original,id:'confirmed-correction',value:{...original.value,address:'Synthetic corrected meeting point',lat:41,lon:-72}};
  assert.deepEqual(venueRouteTargets({...comparison,options:[{...first,candidate}]}),[{id:candidate.id,lat:41,lon:-72}]);
});
