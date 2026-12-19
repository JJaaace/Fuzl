import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatVenueComparisonSchema, unknownHours, unknownPrice, venuePhotoSchema } from '@fuzl/planning';
import type { ChatVenueResults, PlaceCandidate } from '@fuzl/planning';
import { VenuePhotos, PHOTO_LIMITS } from './photos.js';
import { GeoapifyProvider } from './provider.js';

const now=Date.parse('2026-12-18T12:00:00Z');
const signal=new AbortController().signal;
function candidate(id='one',city='Chicago',lat=41.8796,lon=-87.6231):PlaceCandidate{return{
  id,name:'Synthetic Gallery',address:`11 Fixture St, ${city}`,lat,lon,category:'museum',source:'geoapify',sourceUrl:'https://example.invalid/'+id,
  retrievedAt:new Date(now).toISOString(),price:unknownPrice,hours:unknownHours,
};}
function comparison(candidates=[candidate()]):ChatVenueResults{return chatVenueComparisonSchema.parse({kind:'venues',area:{label:'Synthetic area',lat:41.87,lon:-87.62,timeZone:'America/Chicago'},
  query:{area:'Chicago, IL',date:'2026-12-20',start:'13:00',end:null,timeZone:'America/Chicago',radiusKm:8,category:'any'},timeZone:'America/Chicago',found:candidates.length,
  options:candidates.map(c=>({candidate:c,status:'needs-checking',checks:[],reason:'Fixture only',nextStep:'Check details',distanceKm:null,ranking:[]})),
}) as ChatVenueResults;}
const value=(v:unknown)=>({rank:'normal',mainsnak:{snaktype:'value',datavalue:{value:v}}});
function fixture(candidates=[candidate()]){
  const rows=candidates.map((c,index)=>({c,q:'Q'+(100+index),file:`Synthetic_venue_${index}.jpg`,page:1000+index}));
  const wd={entities:Object.fromEntries(rows.map(({c,q,file})=>[q,{id:q,lastrevid:123,labels:{en:{value:c.name}},claims:{P18:[value(file)],P625:[value({latitude:c.lat,longitude:c.lon,precision:.00001,globe:'http://www.wikidata.org/entity/Q2'})]}}]))};
  const commons={query:{pages:rows.map(({file,page})=>({pageid:page,title:'File:'+file,imageinfo:[{
    url:'https://upload.wikimedia.org/wikipedia/commons/a/ab/'+file,descriptionurl:'https://commons.wikimedia.org/wiki/File:'+file,
    thumburl:'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/'+file+'/640px-'+file,thumbwidth:640,thumbheight:400,
    width:1600,height:1000,mime:'image/jpeg',mediatype:'BITMAP',sha1:'a'.repeat(31),
    metadata:[{name:'Make',value:'Fixture camera'},{name:'Model',value:'Test camera'},{name:'DateTimeOriginal',value:'2024:01:01 12:00:00'}],
    extmetadata:{Artist:{value:'<a href="https://example.invalid">Fixture &amp; Author</a>'},Credit:{value:'Own photograph'},LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'},UsageTerms:{value:'Creative Commons Attribution-ShareAlike 4.0'},Categories:{value:'Photographs of venues'},ImageDescription:{value:'A photograph of the listed venue'}},
  }] }))}};
  const mi={entities:Object.fromEntries(rows.map(({q,page})=>['M'+page,{id:'M'+page,statements:{P180:[value({id:q})],P31:[value({id:'Q125191'})]}}]))};
  const calls:URL[]=[];
  const request:typeof fetch=async(input,init)=>{
    const url=new URL(String(input));calls.push(url);
    assert.equal(init?.redirect,'error');assert.match(new Headers(init?.headers).get('user-agent')??'',/FuzlVenuePhotoBot.*github/);
    if(url.hostname==='www.wikidata.org')return Response.json(wd);
    if(url.searchParams.get('action')==='query')return Response.json(commons);
    return Response.json(mi);
  };
  const lookup=async(c:PlaceCandidate)=>({type:'w' as const,id:String(500+rows.findIndex(row=>row.c.id===c.id)),wikidata:rows.find(row=>row.c.id===c.id)!.q});
  return {rows,wd,commons,mi,calls,request,lookup};
}
test('batched exact branch photos span cities/types, preserve license/provenance and cache concurrent comparisons',async()=>{
  const places=[candidate(),{...candidate('two','Seattle',47.61,-122.33),category:'park' as const},{...candidate('three','Austin',30.26,-97.74),category:'cafe' as const}];
  const f=fixture(places);let identities=0,time=now;
  const photos=new VenuePhotos(f.request,()=>time),input=comparison(places),original=structuredClone(input);
  const lookup=async(c:PlaceCandidate)=>{identities++;return f.lookup(c);};
  const [a,b]=await Promise.all([photos.enrich(input,lookup,signal),photos.enrich(input,lookup,signal)]);
  assert.equal(a.options.filter(o=>o.photo).length,3);assert.deepEqual(a,b);assert.deepEqual(input,original);
  assert.equal(f.calls.length,3,'One batch per Wikimedia stage, no per-card fetch loop');assert.equal(identities,3);
  assert.equal(f.calls[0].searchParams.get('ids'),'Q100|Q101|Q102');
  assert.equal(a.options[0].photo?.credit,'Fixture & Author');assert.equal(a.options[0].photo?.match?.venue.address,places[0].address);
  assert.equal(a.options[1].photo?.match?.venue.id,'two');assert.equal(a.options[0].photo?.license,'CC BY-SA 4.0');
  await photos.enrich(comparison(places),lookup,signal);assert.equal(f.calls.length,3);
  time+=PHOTO_LIMITS.positiveMs+1;await photos.enrich(input,lookup,signal);assert.equal(f.calls.length,6);
  const moved=comparison([{...places[0],address:'Another branch',lat:48}]);assert.equal((await photos.enrich(moved,lookup,signal)).options[0].photo,undefined);
});
test('same-name wrong-city, ambiguous identities, brand entities and conflicting depicts/photo evidence never resolve',async()=>{
  for(const issue of ['wrong-city','name','brand-entity','two-coordinates','missing-depicts','no-photograph','generated','restricted','chain-branches']){
    const items=issue==='chain-branches'?[candidate(),candidate('two','Chicago',41.87961,-87.62311)]:[candidate()];
    const f=fixture(items);
    if(issue==='wrong-city')f.wd.entities.Q100.claims.P625=[value({latitude:47.6,longitude:-122.3,precision:.00001,globe:'http://www.wikidata.org/entity/Q2'})];
    if(issue==='brand-entity')Object.assign(f.wd.entities.Q100.claims,{P31:[value({id:'Q783794'})]});
    if(issue==='name')f.wd.entities.Q100.labels.en.value='Same brand, another place';
    if(issue==='two-coordinates')f.wd.entities.Q100.claims.P625.push(value({latitude:41.8796,longitude:-87.6231,precision:.00001,globe:'http://www.wikidata.org/entity/Q2'}));
    if(issue==='missing-depicts')f.mi.entities.M1000.statements.P180=[value({id:'Q999'})];
    if(issue==='no-photograph'){f.mi.entities.M1000.statements.P31=[];f.commons.query.pages[0].imageinfo[0].metadata=[];}
    if(issue==='generated')f.commons.query.pages[0].imageinfo[0].extmetadata.Categories.value='AI-generated photographs';
    if(issue==='restricted')Object.assign(f.commons.query.pages[0].imageinfo[0].extmetadata,{Restrictions:{value:'Additional permission required'}});
    const lookup=issue==='chain-branches'?async()=>({type:'w' as const,id:'500',wikidata:'Q100'}):f.lookup;
    const out=await new VenuePhotos(f.request,()=>now).enrich(comparison(items),lookup,signal);
    assert.ok(out.options.every(o=>!o.photo),issue);
  }
});
test('missing/unsafe/unsupported metadata falls back without changing candidate facts; no unknown rights or tiny images',async()=>{
  for(const issue of ['license','license-url','source','image','thumb','tiny','upscale','missing','no-credit','duplicate']){
    const f=fixture(),row=f.commons.query.pages[0],i=row.imageinfo[0];
    if(issue==='license')i.extmetadata.LicenseShortName.value='All rights reserved';
    if(issue==='license-url')i.extmetadata.LicenseUrl.value='https://example.invalid/license';
    if(issue==='source')i.descriptionurl='https://commons.wikimedia.org.evil.invalid/wiki/File:Synthetic_venue_0.jpg';
    if(issue==='image')i.url='http://127.0.0.1/private.jpg';
    if(issue==='thumb')i.thumburl=i.thumburl.replace('Synthetic_venue_0.jpg/640px-Synthetic_venue_0.jpg','Other_branch.jpg/640px-Other_branch.jpg');
    if(issue==='tiny')i.width=120;
    if(issue==='upscale')i.thumbwidth=2000;
    if(issue==='missing')Object.assign(row,{missing:true});
    if(issue==='no-credit')i.extmetadata.Artist.value='';
    if(issue==='duplicate')f.commons.query.pages.push(row);
    const input=comparison(),out=await new VenuePhotos(f.request,()=>now).enrich(input,f.lookup,signal);
    assert.deepEqual(out,input,issue);
  }
  const multiple=fixture();multiple.wd.entities.Q100.claims.P18.unshift(value('Missing_candidate_photo.jpg'));
  assert.ok((await new VenuePhotos(multiple.request,()=>now).enrich(comparison(),multiple.lookup,signal)).options[0].photo);
  const f=fixture();f.commons.query.pages[0].imageinfo[0].extmetadata.LicenseShortName.value='CC0';f.commons.query.pages[0].imageinfo[0].extmetadata.LicenseUrl.value='http://creativecommons.org/publicdomain/zero/1.0/';
  assert.equal((await new VenuePhotos(f.request,()=>now).enrich(comparison(),f.lookup,signal)).options[0].photo?.license,'CC0 1.0');
});
test('errors, redirects, aborts, negative caches and rate-limit pauses never block or retry recommendations',async()=>{
  for(const failure of ['http','json','redirect','size','aborted','rate']){
    let calls=0,time=now;const input=comparison();
    const request:typeof fetch=async(_url,init)=>{calls++;assert.equal(init?.redirect,'error');if(failure==='redirect')throw Error('Synthetic redirect failure');if(failure==='size')return new Response('x'.repeat(PHOTO_LIMITS.responseBytes+1),{headers:{'Content-Type':'application/json'}});return failure==='rate'?new Response('',{status:429,headers:{'Retry-After':'3600'}}):failure==='http'?new Response('',{status:503}):new Response('not json',{headers:{'Content-Type':'application/json'}});};
    const resolver=new VenuePhotos(request,()=>time),lookup=fixture().lookup,controller=new AbortController();if(failure==='aborted')controller.abort();
    assert.deepEqual(await resolver.enrich(input,lookup,controller.signal),input);
    const n=calls;await resolver.enrich(input,lookup,signal);assert.equal(calls,n,'No automatic retry');
    time+=PHOTO_LIMITS.negativeMs+1;await resolver.enrich(input,lookup,signal);
    if(failure==='rate')assert.equal(calls,n,'Retry-After pause survives negative-cache expiry');
  }
  let fetched=0;const resolver=new VenuePhotos(async()=>{fetched++;throw Error('Must not fetch');});
  const controller=new AbortController(),input=comparison();
  const pending=resolver.enrich(input,async()=>new Promise(()=>{}),controller.signal);controller.abort();
  assert.deepEqual(await pending,input);assert.equal(fetched,0);
  assert.deepEqual(await resolver.enrich(input,undefined,signal),input);
  const confirmed={...input,selected:input.options[0].candidate.id};assert.equal(await resolver.enrich(confirmed,fixture().lookup,signal),confirmed);
});
test('Geoapify preserves stable OSM identities and details lookup rejects another branch or brand-only metadata',async()=>{
  const c=candidate(),p={...c,place_id:c.id,formatted:c.address,feature_type:'details',datasource:{sourcename:'openstreetmap',raw:{osm_type:'w',osm_id:500}},wiki_and_media:{wikidata:'Q100'}};
  let calls=0;
  const provider=new GeoapifyProvider('synthetic-key',async(input)=>{calls++;const url=new URL(String(input));assert.equal(url.pathname,'/v2/place-details');assert.equal(url.searchParams.get('features'),'details');return Response.json({features:[{properties:p}]});});
  assert.deepEqual(await provider.photoIdentity(c,signal),{type:'w',id:'500',wikidata:'Q100'});
  p.formatted='Another city';assert.equal(await provider.photoIdentity(c,signal),null);p.formatted=c.address;
  p.lat=47;assert.equal(await provider.photoIdentity(c,signal),null);p.lat=c.lat;
  p.wiki_and_media={wikidata:''};Object.assign(p.datasource.raw,{'brand:wikidata':'Q100'});assert.equal(await provider.photoIdentity(c,signal),null);
  p.wiki_and_media={wikidata:'Q100'};p.place_id='a-different-provider-encoding';
  assert.deepEqual(await provider.photoIdentity({...c,providerIdentity:{type:'w',id:'500'}},signal),{type:'w',id:'500',wikidata:'Q100'});
  p.datasource.raw.osm_id=501;assert.equal(await provider.photoIdentity({...c,providerIdentity:{type:'w',id:'500'}},signal),null);
  const before=calls;assert.deepEqual(await provider.photoIdentity({...c,providerIdentity:{type:'w',id:'500',wikidata:'Q100'}},signal),{type:'w',id:'500',wikidata:'Q100'});assert.equal(calls,before);
});
test('photo contract rejects external destinations, mismatched thumbnails and incomplete automatic provenance',()=>{
  const base={image:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Venue.jpg',source:'https://commons.wikimedia.org/wiki/File:Venue.jpg',credit:'Test',license:'CC BY 4.0'};
  assert.ok(venuePhotoSchema.safeParse(base).success);
  for(const patch of [{image:'https://upload.wikimedia.org:444/wikipedia/commons/a/ab/Venue.jpg'},{image:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Other.jpg'},{thumbnail:base.image},{match:{venue:{id:'one',name:'Venue',address:'Address',lat:1,lon:1},method:'wikidata-commons',resolvedAt:new Date(now).toISOString()}}])assert.equal(venuePhotoSchema.safeParse({...base,...patch}).success,false);
});

test('recorded public Chicago metadata resolves without live requests, including current CDN/UTM and optional depicts',async()=>{
  const {readFile}=await import('node:fs/promises');
  const recorded=JSON.parse(await readFile(new URL('./photo-recording.json',import.meta.url),'utf8'));
  const c={...candidate('recorded-chicago'),name:'The Art Institute of Chicago',address:'The Art Institute of Chicago, 111 South Michigan Avenue, Chicago, IL 60603, United States of America',lat:41.879605,lon:-87.6230716};
  let calls=0;
  const resolver=new VenuePhotos(async input=>{calls++;const url=new URL(String(input));return Response.json(url.hostname==='www.wikidata.org'?recorded.wikidata:url.searchParams.get('action')==='query'?recorded.commons:recorded.mediainfo);},()=>now);
  const out=await resolver.enrich(comparison([c]),async()=>({type:'r',id:'1870546',wikidata:'Q239303'}),signal);
  const photo=out.options[0].photo;assert.ok(photo);assert.equal(calls,3);
  assert.equal(photo.match?.identity?.wikidata,'Q239303');assert.equal(photo.license,'CC BY 2.0');assert.equal(photo.match?.depictsChecked,false);
  assert.ok(photo.thumbnail?.startsWith('https://thumb.wikimedia.org/'));
  assert.match(photo.thumbnail!,/utm_content=thumbnail/);assert.match(photo.image,/utm_content=original/);
  assert.match(photo.credit,/ajay_suresh/);
});
