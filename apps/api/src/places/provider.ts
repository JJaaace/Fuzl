import { z } from 'zod';
import { createHash } from 'node:crypto';
import { candidateSchema, placeSourceIdentitySchema, osmIdentitySchema, unknownHours, unknownPrice, normalizePlaceName, parseUsArea, usState, zoneSchema, straightLineKm, sourceLinkSchema, venueListingSchema } from '@fuzl/planning';
import type { AreaChoice, ChatTravelMode, PlaceCandidate, PlaceQuery, PlaceDiscovery, RouteOrigin, PhotoIdentity } from '@fuzl/planning';
import { ExtractionError } from '../extraction/errors.js';
export interface VenueProvider { search(query: Pick<PlaceQuery, 'area' | 'radiusKm' | 'category' | 'resolutionId'>, signal: AbortSignal): Promise<PlaceDiscovery> }
const categories = {
  park:'leisure.park', museum:'entertainment.museum', restaurant:'catering.restaurant', cafe:'catering.cafe',
  bowling:'entertainment.bowling_alley', gallery:'entertainment.culture.gallery', 'arts-centre':'entertainment.culture.arts_centre',
  cinema:'entertainment.cinema', arcade:'entertainment.amusement_arcade', 'escape-room':'entertainment.escape_game',
  aquarium:'entertainment.aquarium', planetarium:'entertainment.planetarium', climbing:'entertainment.activity_park.climbing',
} satisfies Record<Exclude<PlaceQuery['category'],'any'>,string>;
type Activity=keyof typeof categories;
const families:Activity[][]=[['museum','gallery','arts-centre','aquarium','planetarium'],['bowling','arcade','escape-room','climbing'],['cinema','park'],['cafe','restaurant']];
// Reserve separate result slots for activity families, so a dense cluster of
// nearby restaurants cannot crowd out every attraction. At most 4 calls / 20 rows.
export function discoveryBatches(query:Pick<PlaceQuery,'category'>,ideas:readonly Activity[],focus:readonly Activity[]=[]){
  if(query.category!=='any')return [{types:[query.category],limit:20}];
  const allowed=[...new Set(ideas.length?ideas:Object.keys(categories) as Activity[])];
  if(!ideas.length)return [{types:allowed,limit:20}]; // legacy Places entry point
  const preferred=allowed.filter(type=>focus.includes(type));
  const remainder=allowed.filter(type=>!preferred.includes(type));
  let groups=families.map(family=>remainder.filter(type=>family.includes(type))).filter(group=>group.length);
  if(preferred.length){
    if(groups.length===4)groups=[...groups.slice(0,2),[...groups[2],...groups[3]]];
    groups=[preferred,...groups];
  }
  return groups.map((types,index)=>({types,limit:Math.floor(20/groups.length)+(index<20%groups.length?1:0)}));
}

const upstream = () => new ExtractionError(502, 'places_invalid_response', 'The venue provider returned unsupported location or place data. No demo results were substituted.');
const placeProperties = z.object({ datasource:z.unknown().optional(),wiki_and_media:z.unknown().optional(), opening_hours:z.unknown().optional(), website:z.unknown().optional(), place_id: z.string().min(1).max(300), name: z.string().min(1).max(160), formatted: z.string().max(300).nullish(), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), categories: z.array(z.string()).optional(), city: z.string().max(100).nullish(), town: z.string().max(100).nullish(), village: z.string().max(100).nullish(), municipality: z.string().max(100).nullish(), state: z.string().max(100).nullish(), state_code: z.string().max(100).nullish(), timezone: z.object({ name: z.string() }).nullish() });
type Properties = z.infer<typeof placeProperties>;
type Listing = NonNullable<PlaceCandidate['listing']>;
type DetailMatch = Properties | 'branch-conflict' | null;
type BranchPoint = Pick<PlaceCandidate, 'name' | 'address' | 'lat' | 'lon'>;
const addressWords: Record<string, string> = { north:'n', south:'s', east:'e', west:'w', street:'st', avenue:'ave', road:'rd', boulevard:'blvd', drive:'dr', lane:'ln', court:'ct', place:'pl', highway:'hwy' };
function numberedStreet({ address, name }: BranchPoint) {
  const label = normalizePlaceName(name);
  const line = address?.split(',').map(normalizePlaceName).find(part => part !== label && /^\d{1,7}[a-z]?\s+\p{L}/iu.test(part));
  return line?.replace(/\s+(?:suite|ste|unit|apt|floor)\s+[\w-]+$/i, '').replace(/\p{L}+/gu, word => Object.hasOwn(addressWords, word) ? addressWords[word] : word);
}
// Identity continuity allows detection of a disagreement. Transferring fields
// still requires the original strict address and geometry match.
function branchDisagrees(a: BranchPoint, b: BranchPoint) {
  const first = numberedStreet(a), second = numberedStreet(b);
  return !!first && !!second && first !== second ||
    a.lat !== null && a.lon !== null && (straightLineKm({ label: '', lat: a.lat, lon: a.lon, timeZone: null }, b) ?? 0) > 0.15;
}
function withListingIssue(candidate: PlaceCandidate, issue: NonNullable<Listing['issue']>): PlaceCandidate {
  return { ...candidate, listing: { issue, ...(candidate.listing?.brand ? { brand: candidate.listing.brand } : {}) }, price: unknownPrice, hours: unknownHours };
}
const geoResult = z.object({ formatted: z.string().min(1).max(300), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), country_code: z.literal('us'), result_type: z.enum(['unknown', 'amenity', 'building', 'street', 'suburb', 'district', 'postcode', 'city', 'county', 'state', 'country']), place_id: z.string().max(300).optional(), city: z.string().nullish(), town: z.string().nullish(), village: z.string().nullish(), municipality: z.string().nullish(), suburb: z.string().nullish(), district: z.string().nullish(), name: z.string().nullish(), state: z.string().nullish(), state_code: z.string().nullish(), postcode: z.string().nullish(), timezone: z.object({ name: z.string() }).nullish() });
// Only the POI's own wikidata tag is eligible; brand/operator links are ignored.
function sourceIdentity(input:{datasource?:unknown;wiki_and_media?:unknown}){
  const source=z.object({sourcename:z.literal('openstreetmap'),raw:z.object({osm_type:z.enum(['n','w','r']),osm_id:z.union([z.string(),z.number().int().positive().max(Number.MAX_SAFE_INTEGER)]),wikidata:z.string().optional()})}).safeParse(input.datasource);
  if(!source.success)return undefined;
  const wiki=z.object({wikidata:z.string().optional()}).safeParse(input.wiki_and_media);
  const raw=source.data.raw,tag=wiki.success?wiki.data.wikidata:undefined;
  const q=tag&&raw.wikidata&&tag!==raw.wikidata?undefined:tag??raw.wikidata;
  const id=placeSourceIdentitySchema.safeParse({type:raw.osm_type,id:String(raw.osm_id),...(q&&/^Q[1-9]\d{0,15}$/.test(q)?{wikidata:q}:{})});
  return id.success?id.data:undefined;
}
export type PersonalRoutes = {kind:'choose-origin';choices:{id:string;label:string}[]} |
  {kind:'routes';values:{minutes:number|null;meters:number|null}[];approximate:boolean};
export class GeoapifyProvider implements VenueProvider {
  private sent=0;
  get httpRequests(){return this.sent;}
  constructor(private key: string, private request: typeof fetch = fetch, private now = Date.now) {}
  private async json(url: URL, signal: AbortSignal, body?: unknown): Promise<unknown> {
    // URL includes the backend credential. Never log it or serialize fetch errors.
    let response: Response;
    try { signal.throwIfAborted();this.sent++;response = await this.request(url, { signal, redirect: 'error', headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }); }
    catch { throw new ExtractionError(signal.aborted ? 504 : 502, signal.aborted ? 'places_timeout' : 'places_network', signal.aborted ? 'Venue search timed out or was cancelled. Retry deliberately.' : 'Could not reach the venue provider. Your summary was kept.'); }
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status;
      throw new ExtractionError(status === 429 ? 429 : status === 401 || status === 403 ? 503 : 502, status === 429 ? 'places_quota' : status === 401 || status === 403 ? 'places_access' : 'places_http', status === 429 ? 'Geoapify quota or rate limit reached (HTTP 429). Check your Free plan dashboard and wait; no retry or paid fallback ran.' : status === 401 || status === 403 ? `Geoapify denied access (HTTP ${status}). Check the backend key and project restrictions; do not enable billing.` : `Geoapify returned HTTP ${status}. Retry deliberately after checking service availability.`);
    }
    if (!response.body) throw upstream();
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = []; let bytes = 0;
    try {
      while (true) { const next = await reader.read(); if (next.done) break; bytes += next.value.length; if (bytes > 512000) { await reader.cancel(); throw upstream(); } chunks.push(next.value); }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch (error) { if (error instanceof ExtractionError) throw error; if (signal.aborted) throw new ExtractionError(504, 'places_timeout', 'Venue search timed out. Retry deliberately.'); throw upstream(); }
  }
  async resolve(query: Pick<PlaceQuery, 'area' | 'resolutionId'>, signal: AbortSignal): Promise<{ area: import('@fuzl/planning').PlaceArea } | { choices: AreaChoice[] }> {
    const requested = parseUsArea(query.area);
    if (!requested) throw new ExtractionError(400, 'area_invalid', 'Enter a US city with a valid state, or a five-digit ZIP. Leading zeros are required.');
    const geo = new URL('https://api.geoapify.com/v1/geocode/search');
    geo.searchParams.set('apiKey', this.key); geo.searchParams.set('format', 'json'); geo.searchParams.set('limit', '5'); geo.searchParams.set('filter', 'countrycode:us');
    geo.searchParams.set('type', requested.zip ? 'postcode' : 'city');
    if (requested.zip) geo.searchParams.set('postcode', requested.zip);
    else { geo.searchParams.set('city', requested.city!); if (requested.state) geo.searchParams.set('state', requested.state); }
    const geocoded = z.object({ results: z.array(geoResult).max(5) }).safeParse(await this.json(geo, signal));
    if (!geocoded.success) throw upstream();
    const plausible = geocoded.data.results.filter(r => requested.zip ? r.result_type === 'postcode' && r.postcode === requested.zip : ['city', 'suburb', 'district'].includes(r.result_type) && (!requested.state || usState(r.state_code ?? r.state ?? '') === requested.state));
    if (!plausible.length) throw new ExtractionError(422, 'area_not_found', 'No matching US city/state or ZIP was found. Check the spelling, state and all five ZIP digits.');
    const choices: AreaChoice[] = [];
    const rows = new Map<string, typeof plausible[number]>();
    for (const row of plausible) {
      const id = row.place_id ?? `area:${row.lat}:${row.lon}:${row.state_code ?? row.state ?? ''}:${row.postcode ?? ''}`;
      if (rows.has(id)) continue;
      rows.set(id, row);
      choices.push({ id, label: row.formatted, lat: row.lat, lon: row.lon, city: row.city ?? row.town ?? row.village ?? row.municipality ?? row.suburb ?? row.district ?? row.name ?? null, state: row.state_code ?? row.state ?? null, postcode: row.postcode ?? null, timeZone: zoneSchema.safeParse(row.timezone?.name).success ? row.timezone!.name : null });
    }
    const single = plausible[0];
    const exact = (row: typeof single) => !!requested.zip || [row.city, row.town, row.village, row.municipality, row.suburb, row.district, row.name].some(n => n && normalizePlaceName(n) === normalizePlaceName(requested.city!));
    // Geoapify can return multiple IDs for the same municipality (different
    // datasets/administrative records). Accept only nearby exact city-level
    // matches with the same state and reliable time zone. Distinct localities
    // and ZIP ambiguity still require a deliberate selection.
    const sameMunicipality = !requested.zip && choices.length > 1 && !!choices[0].state && !!choices[0].timeZone &&
      plausible.every(row => row.result_type === 'city' && exact(row) && usState(row.state_code ?? row.state ?? '') === usState(choices[0].state!) &&
        row.timezone?.name === choices[0].timeZone && (straightLineKm(choices[0],row) ?? Infinity) <= 10);
    if (!query.resolutionId && (!exact(single) || choices.length > 1 && !sameMunicipality)) return { choices };
    const location = query.resolutionId ? rows.get(query.resolutionId) : single;
    if (!location) throw new ExtractionError(422, 'area_choice_changed', 'That area choice is no longer available. Search again and choose a current area.');
    const selected = choices.find(c => c.id === (query.resolutionId ?? choices[0].id))!;
    // Choice IDs belong only to clarification. Results use the strict public
    // area contract, so do not leak an extra id into Places/Events responses.
    const area = { label: selected.label, lat: selected.lat, lon: selected.lon, city: selected.city, state: selected.state, postcode: selected.postcode, timeZone: selected.timeZone };
    return { area };
  }
  private detailResults=new Map<string,{expires:number;value:Promise<DetailMatch>}>();
  private detailKey(candidate:PlaceCandidate){return JSON.stringify([candidate.id,candidate.name,candidate.address,candidate.lat,candidate.lon,candidate.providerIdentity?.type,candidate.providerIdentity?.id]);}
  private async matchedDetails(candidate:PlaceCandidate,signal:AbortSignal):Promise<DetailMatch>{
    if(candidate.source!=='geoapify'||!candidate.address||candidate.lat===null||candidate.lon===null)return null;
    const url=new URL('https://api.geoapify.com/v2/place-details');
    url.searchParams.set('apiKey',this.key);url.searchParams.set('features','details');
    const original=candidate.providerIdentity;
    if(original){url.searchParams.set('osm_type',original.type);url.searchParams.set('osm_id',original.id);}
    else url.searchParams.set('id',candidate.id);
    const reply=z.object({features:z.array(z.object({properties:z.unknown()})).max(10)}).safeParse(await this.json(url,signal));
    if(!reply.success)return null;
    const associated=reply.data.features.flatMap(feature=>{
      const p=placeProperties.extend({feature_type:z.literal('details')}).safeParse(feature.properties);
      if(!p.success)return [];
      const identity=sourceIdentity(p.data);
      if(!identity||(original?identity.id!==original.id||identity.type!==original.type:p.data.place_id!==candidate.id))return [];
      return [p.data];
    });
    if (associated.some(row => branchDisagrees(candidate, { name: row.name, address: row.formatted ?? null, lat: row.lat, lon: row.lon }))) return 'branch-conflict';
    if (associated.length !== 1) return null;
    const [match] = associated;
    return normalizePlaceName(match.name)===normalizePlaceName(candidate.name)&&normalizePlaceName(match.formatted??'')===normalizePlaceName(candidate.address)&&
      Math.abs(match.lat-candidate.lat)<=.0002&&Math.abs(match.lon-candidate.lon)<=.0002 ? match : null;
  }
  async enrichListing(candidate:PlaceCandidate,signal:AbortSignal):Promise<PlaceCandidate>{
    if (candidate.listing?.issue) return candidate;
    const key=this.detailKey(candidate),cached=this.detailResults.get(key);
    const value=cached&&cached.expires>this.now()?cached.value:this.matchedDetails(candidate,signal).catch(()=>null);
    if(this.detailResults.size>=20)this.detailResults.delete(this.detailResults.keys().next().value!);
    this.detailResults.set(key,{expires:this.now()+120000,value});
    const details=await value;
    if(!details||signal.aborted)return candidate;
    if (details === 'branch-conflict') return withListingIssue(candidate, details);
    const identity=sourceIdentity(details);
    const tags=z.object({sourcename:z.literal('openstreetmap'),raw:z.record(z.string(),z.unknown())}).safeParse(details.datasource);
    if(!identity||!tags.success)return candidate;
    const raw=tags.data.raw,{ listing: extra, openingHours }=readListingDetails(details,raw),listing={...candidate.listing};
    if (extra?.issue) return withListingIssue(candidate, extra.issue);
    const conflicts=new Set<string>([...(candidate.listing?.conflicts??[]), ...(extra?.conflicts??[])]);
    for(const [name,value] of Object.entries(extra??{})){
      if(name==='conflicts')continue;
      const old=listing[name as keyof typeof listing];
      if(old!==undefined&&old!==value){conflicts.add(name);delete listing[name as keyof typeof listing];}
      else if(!conflicts.has(name))Object.assign(listing,{[name]:value});
    }
    if (conflicts.has('website')) delete listing.website;
    let price=candidate.price,hours=candidate.hours;
    const admission=readAdmission(raw,candidate.category);
    if(admission){
      if(price.amount!==null&&(price.amount!==admission.amount||price.currency!==admission.currency)){conflicts.add('price');price=unknownPrice;}
      else if(!conflicts.has('price')&&price.amount===null)price={...admission,basis:'per-person',coverage:'admission-only'};
    }else if(price.amount!==null&&(raw.fee!==undefined||raw.charge!==undefined)){conflicts.add('price');price=unknownPrice;}
    if (conflicts.has('hours') || openingHours && hours.text && hours.text !== openingHours) {
      conflicts.add('hours');
      hours=unknownHours;
    } else if(openingHours&&candidate.timeZone&&hours.kind==='unknown') {
      hours={...unknownHours,kind:'regular',text:openingHours,timeZone:candidate.timeZone};
    }
    const sourceUrl=`https://www.openstreetmap.org/${({n:'node',w:'way',r:'relation'} as const)[identity.type]}/${identity.id}`;
    const result=candidateSchema.parse({...candidate,providerIdentity:identity,sourceUrl,price,hours,listing:{...listing,...(conflicts.size?{conflicts:[...conflicts]}:{})}});
    this.detailResults.set(this.detailKey(result),{expires:this.now()+120000,value});
    return result;
  }
  async photoIdentity(candidate:PlaceCandidate,signal:AbortSignal):Promise<PhotoIdentity|null>{
    if(candidate.source!=='geoapify'||candidate.listing?.issue||!candidate.address||candidate.lat===null||candidate.lon===null)return null;
    if(candidate.providerIdentity?.wikidata)return osmIdentitySchema.parse(candidate.providerIdentity);
    const cached=this.detailResults.get(this.detailKey(candidate));
    const p=cached&&cached.expires>this.now()?await cached.value:await this.matchedDetails(candidate,signal);
    const identity=p&&p!=='branch-conflict'?sourceIdentity(p):undefined;
    return identity?.wikidata?osmIdentitySchema.parse(identity):null;
  }
  async driveTimes(zip: string, targets: { lat: number; lon: number }[], signal: AbortSignal, mode:ChatTravelMode='drive'): Promise<(number | null)[]> {
    if (!/^\d{5}$/.test(zip) || targets.length < 1 || targets.length > 3) throw new ExtractionError(400, 'route_input', 'Enter a five-digit starting ZIP for up to three venues.');
    const origin = await this.resolve({ area: zip }, signal);
    if ('choices' in origin) throw new ExtractionError(422, 'route_area', 'The starting ZIP did not resolve to one area. Try another nearby ZIP.');
    return (await this.routeMatrix(origin.area,targets,signal,mode)).map(value=>value.minutes);
  }
  async personalRoutes(origin:RouteOrigin,targets:{lat:number;lon:number}[],signal:AbortSignal,mode:ChatTravelMode,resolutionId?:string):Promise<PersonalRoutes>{
    if(targets.length<1||targets.length>3)throw new ExtractionError(400,'route_input','Choose up to three current venues.');
    if(origin.kind==='location'){
      if(origin.accuracy>10000)throw new ExtractionError(422,'route_accuracy','Your location is too approximate for a useful route. Refresh it or enter a starting area.');
      return {kind:'routes',values:await this.routeMatrix(origin,targets,signal,mode),approximate:origin.accuracy>250};
    }
    if(origin.kind==='zip'){
      const resolved=await this.resolve({area:origin.text},signal);
      if('choices' in resolved)throw new ExtractionError(422,'route_area','The ZIP did not resolve to one starting area. Enter a nearby ZIP or neighborhood.');
      return {kind:'routes',values:await this.routeMatrix(resolved.area,targets,signal,mode),approximate:true};
    }
    const url=new URL('https://api.geoapify.com/v1/geocode/search');
    url.searchParams.set('apiKey',this.key);url.searchParams.set('text',origin.text);
    url.searchParams.set('format','json');url.searchParams.set('limit','5');url.searchParams.set('filter','countrycode:us');
    const parsed=z.object({results:z.array(geoResult.extend({rank:z.object({confidence:z.number().min(0).max(1)}).optional()})).max(5)}).safeParse(await this.json(url,signal));
    if(!parsed.success)throw upstream();
    const choices=parsed.data.results.filter(row=>!['unknown','state','country','county'].includes(row.result_type)).map(row=>({
      id:createHash('sha256').update(JSON.stringify([row.formatted,row.lat,row.lon])).digest('hex'),label:row.formatted,row,
    }));
    if(!choices.length)throw new ExtractionError(422,'route_origin_missing','No usable starting point was found. Add a city/state, ZIP or more address detail.');
    // Always let the member confirm a free-text match. Never pick a city silently.
    if(!resolutionId)return {kind:'choose-origin',choices:choices.map(({id,label})=>({id,label}))};
    const selected=choices.find(choice=>choice.id===resolutionId);
    if(!selected)throw new ExtractionError(409,'route_origin_changed','That location match changed. Enter the starting point again and confirm a current match.');
    const approximate=origin.kind!=='address'||selected.row.result_type!=='building'||(selected.row.rank?.confidence??0)<.95;
    return {kind:'routes',values:await this.routeMatrix(selected.row,targets,signal,mode),approximate};
  }
  private async routeMatrix(origin:{lat:number;lon:number},targets:{lat:number;lon:number}[],signal:AbortSignal,mode:ChatTravelMode){
    const url = new URL('https://api.geoapify.com/v1/routematrix');
    url.searchParams.set('apiKey', this.key);
    const result = z.object({ sources_to_targets: z.tuple([z.array(z.object({
      source_index: z.literal(0), target_index: z.number().int().nonnegative(), time: z.number().finite().nonnegative().nullable(),distance:z.number().finite().nonnegative().max(10000000).nullable().optional(),
    })).length(targets.length)]) }).safeParse(await this.json(url, signal, {
      mode, sources: [{ location: [origin.lon, origin.lat] }],
      targets: targets.map(target => ({ location: [target.lon, target.lat] })),
    }));
    if (!result.success) throw upstream();
    const cells = result.data.sources_to_targets[0];
    const indexed = new Map(cells.map(cell => [cell.target_index, cell]));
    if (indexed.size !== targets.length || targets.some((_, index) => !indexed.has(index))) throw upstream();
    return targets.map((_, index) => {
      const cell=indexed.get(index)!;
      const minutes=cell.time===null||cell.time>86400?null:Math.ceil(cell.time/60);
      return {minutes,meters:minutes===null?null:cell.distance??null};
    });
  }
  async search(query: Pick<PlaceQuery, 'area' | 'radiusKm' | 'category' | 'resolutionId'>, signal: AbortSignal): Promise<PlaceDiscovery> {
    const resolved = await this.resolve(query, signal);
    if ('choices' in resolved) return resolved;
    return this.searchResolved(resolved.area,query,signal);
  }
  async searchResolved(area: import('@fuzl/planning').PlaceArea, query: Pick<PlaceQuery,'radiusKm'|'category'>, signal: AbortSignal, ideas:readonly Activity[] = [],focus:readonly Activity[]=[]):Promise<Extract<PlaceDiscovery,{area:unknown}>>{
    const batches=discoveryBatches(query,ideas,focus);
    const results=await Promise.allSettled(batches.map(batch=>this.searchBatch(area,query.radiusKm,batch,signal)));
    const successes=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
    if(!successes.length)throw (results.find(result=>result.status==='rejected') as PromiseRejectedResult).reason;
    const candidates=new Map<string,PlaceCandidate>();
    const byOsm = new Map<string,string>();
    const osmKey = ({ providerIdentity }: PlaceCandidate) => providerIdentity && `${providerIdentity.type}:${providerIdentity.id}`;
    for (const candidate of successes.flat()) {
      const key = osmKey(candidate);
      const previous = candidates.get(candidate.id) ?? (key ? candidates.get(byOsm.get(key) ?? '') : undefined);
      if (!previous) candidates.set(candidate.id, candidate);
      else {
        const priorKey = osmKey(previous);
        const issue = branchDisagrees(previous, candidate) || key && priorKey && key !== priorKey ? 'branch-conflict'
          : previous.listing?.issue ?? candidate.listing?.issue;
        if (issue) candidates.set(previous.id, withListingIssue(previous, issue));
      }
      if (key) byOsm.set(key, previous?.id ?? candidate.id);
    }
    return {area,candidates:[...candidates.values()],partial:successes.length!==batches.length,
      discoveryCounts:batches.map((batch,i)=>({categories:batch.types,limit:batch.limit,returned:results[i].status==='fulfilled'?results[i].value.length:null}))};
  }
  private async searchBatch(area:import('@fuzl/planning').PlaceArea,radiusKm:number,batch:{types:Activity[];limit:number},signal:AbortSignal){
    const url = new URL('https://api.geoapify.com/v2/places');
    url.searchParams.set('apiKey', this.key);url.searchParams.set('categories',batch.types.map(type=>categories[type]).join(','));url.searchParams.set('limit',String(batch.limit));url.searchParams.set('filter', `circle:${area.lon},${area.lat},${radiusKm * 1000}|countrycode:us`);url.searchParams.set('bias', `proximity:${area.lon},${area.lat}`);
    const data = z.object({ features: z.array(z.object({ properties: z.unknown() })).max(batch.limit) }).safeParse(await this.json(url, signal));
    if (!data.success) throw upstream();
    const retrievedAt = new Date(this.now()).toISOString();
    const candidates: PlaceCandidate[] = [];
    for (const feature of data.data.features) {
      if (typeof feature.properties === 'object' && feature.properties !== null && (!('name' in feature.properties) || feature.properties.name === null || feature.properties.name === '')) continue;
      const parsed = placeProperties.safeParse(feature.properties);
      if (!parsed.success) throw upstream();
      const p = parsed.data;
      // Prefer the requested exact activity when a POI carries several tags.
      const matching=(Object.keys(categories) as Activity[]).filter(k=>p.categories?.some(c=>c===categories[k]||c.startsWith(categories[k]+'.')));
      const category:PlaceCandidate['category']=batch.types.find(type=>matching.includes(type))??matching.at(0)??'any';
      const identity=sourceIdentity(p);
      const tags=z.object({sourcename:z.literal('openstreetmap'),raw:z.record(z.string(),z.unknown())}).safeParse(p.datasource);
      const raw=identity&&tags.success?tags.data.raw:null;
      const itemUrl=identity&&`https://www.openstreetmap.org/${({n:'node',w:'way',r:'relation'} as const)[identity.type]}/${identity.id}`;
      const timeZone=zoneSchema.safeParse(p.timezone?.name).success?p.timezone!.name:null;
      const metadata=raw?readListingDetails(p,raw):null;
      const listing=metadata?.listing;
      // Conditional charges, group/time units, ambiguous fees and food prices
      // are never converted to per-person admission. No listing proves total.
      const admission=raw?readAdmission(raw,category):null;
      const price=admission===null?unknownPrice:{amount:admission.amount,currency:admission.currency,basis:'per-person' as const,coverage:'admission-only' as const};
      const hours=metadata?.openingHours&&timeZone?
        {...unknownHours,kind:'regular' as const,text:metadata.openingHours,timeZone}:unknownHours;
      const candidate=candidateSchema.parse({ ...(identity?{providerIdentity:identity}:{}),...(listing?{listing}:{}),id: p.place_id, name: p.name, address: p.formatted ?? null, lat: p.lat, lon: p.lon, category, source: 'geoapify', sourceUrl:itemUrl||`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`, retrievedAt, price, hours, city: p.city ?? p.town ?? p.village ?? p.municipality ?? null, state: p.state_code ?? p.state ?? null, timeZone });
      candidates.push(listing?.issue ? withListingIssue(candidate, listing.issue) : candidate);
    }
    return candidates;
  }
}
// Free entry to a facility does not establish the cost of a game, film,
// climbing session or class. Only visitor attractions can supply a zero
// admission claim from a general listing; even those have unknown extras.
export function listingAdmissionAllowed(category:PlaceCandidate['category'],amount:number){
  return !['any','cafe','restaurant'].includes(category)&&
    (amount>0||['museum','gallery','park','aquarium','planetarium'].includes(category));
}
function readAdmission(raw:Record<string,unknown>,category:PlaceCandidate['category']){
  if(Object.keys(raw).some(key=>key.startsWith('fee:')||key.startsWith('charge:')))return null;
  if(raw.fee==='no'&&raw.charge===undefined)return listingAdmissionAllowed(category,0)?{amount:0,currency:'USD'}:null;
  if(raw.fee!=='yes'||typeof raw.charge!=='string')return null;
  const match=raw.charge.match(/^(\d{1,5}(?:\.\d{1,2})?) ([A-Z]{3})\/person$/);
  return match&&listingAdmissionAllowed(category,Number(match[1]))?{amount:Number(match[1]),currency:match[2]}:null;
}
function publicWebsite(value: unknown){
  if (typeof value !== 'string' || !sourceLinkSchema.safeParse(value).success) return undefined;
  const url=new URL(value);
  return url.protocol==='https:'&&!url.search&&!url.hash&&url.hostname.includes('.')&&!/^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(url.hostname) ? url.toString() : undefined;
}
const venueUses = ['amenity','shop','tourism','leisure','office'];
const retiredUses = ['disused','abandoned','closed','vacant','no'];
const lifecyclePrefixes = ['disused','abandoned','demolished','removed','razed','destroyed','was'];
function listedUse(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !retiredUses.includes(value.trim().toLowerCase());
}
function inactiveListing(raw: Record<string, unknown>) {
  const retired = (key: string) => lifecyclePrefixes.some(prefix => {
    const former = raw[`${prefix}:${key}`];
    return listedUse(former) && (!listedUse(raw[key]) || former === raw[key]);
  });
  return venueUses.some(retired) && venueUses.every(key => !listedUse(raw[key]) || retired(key));
}
function listedHours(value: unknown) {
  return typeof value === 'string' && value.length <= 300 ? value.trim() || undefined : undefined;
}
function readListingDetails(properties: Properties,raw:Record<string,unknown>){
  const rawWebsite=publicWebsite(raw.website), normalizedWebsite=publicWebsite(properties.website);
  const rawHours=listedHours(raw.opening_hours), normalizedHours=listedHours(properties.opening_hours);
  const conflicts = [];
  if (rawWebsite && normalizedWebsite && rawWebsite !== normalizedWebsite) conflicts.push('website');
  if (rawHours && normalizedHours && rawHours !== normalizedHours) conflicts.push('hours');
  const website = conflicts.includes('website') ? undefined : normalizedWebsite ?? rawWebsite;
  const openingHours = conflicts.includes('hours') ? undefined : normalizedHours ?? rawHours;
  const closed = inactiveListing(raw) || !!openingHours && /^(?:Mo-Su\s+)?(?:off|closed)$/i.test(openingHours);
  const age=typeof raw.min_age==='number'&&Number.isInteger(raw.min_age)&&raw.min_age>=0?raw.min_age:typeof raw.min_age==='string'&&/^\d{1,3}$/.test(raw.min_age)?Number(raw.min_age):undefined;
  const parsed=venueListingSchema.safeParse({...(raw.indoor==='yes'||raw.indoor==='no'?{indoor:raw.indoor==='yes'}:{}),
    ...(raw.museum==='history'?{historyMuseum:true}:{}),...(age!==undefined&&age<=120?{minimumAge:age}:{}),
    ...(['required','recommended','yes','no'].includes(String(raw.reservation))?{reservation:raw.reservation}:{}),
    ...(website?{website}:{}),...(typeof raw.brand==='string'&&raw.brand.trim()&&raw.brand.length<=160?{brand:raw.brand}:{}),
    ...(closed ? { issue: 'reported-closed' } : {}), ...(conflicts.length ? { conflicts } : {}),
  });
  return { listing: parsed.success&&Object.keys(parsed.data).length?parsed.data:undefined, openingHours };
}
