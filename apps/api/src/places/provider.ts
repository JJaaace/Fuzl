import { z } from 'zod';
import { createHash } from 'node:crypto';
import { candidateSchema, placeSourceIdentitySchema, osmIdentitySchema, unknownHours, unknownPrice, normalizePlaceName, parseUsArea, usState, zoneSchema, straightLineKm } from '@fuzl/planning';
import type { AreaChoice, ChatTravelMode, PlaceCandidate, PlaceQuery, PlaceDiscovery, RouteOrigin, PhotoIdentity } from '@fuzl/planning';
import { ExtractionError } from '../extraction/errors.js';
export interface VenueProvider { search(query: Pick<PlaceQuery, 'area' | 'radiusKm' | 'category' | 'resolutionId'>, signal: AbortSignal): Promise<PlaceDiscovery> }
const categories = { any: 'leisure.park,entertainment.museum,catering.restaurant,catering.cafe,entertainment.bowling_alley', park: 'leisure.park', museum: 'entertainment.museum', restaurant: 'catering.restaurant', cafe: 'catering.cafe', bowling: 'entertainment.bowling_alley' };
const upstream = () => new ExtractionError(502, 'places_invalid_response', 'The venue provider returned unsupported location or place data. No demo results were substituted.');
const placeProperties = z.object({ datasource:z.unknown().optional(),wiki_and_media:z.unknown().optional(), place_id: z.string().min(1).max(300), name: z.string().min(1).max(160), formatted: z.string().max(300).nullish(), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), categories: z.array(z.string()).optional(), city: z.string().max(100).nullish(), town: z.string().max(100).nullish(), village: z.string().max(100).nullish(), municipality: z.string().max(100).nullish(), state: z.string().max(100).nullish(), state_code: z.string().max(100).nullish(), timezone: z.object({ name: z.string() }).nullish() });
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
  async photoIdentity(candidate:PlaceCandidate,signal:AbortSignal):Promise<PhotoIdentity|null>{
    if(candidate.source!=='geoapify'||!candidate.address||candidate.lat===null||candidate.lon===null)return null;
    if(candidate.providerIdentity?.wikidata)return osmIdentitySchema.parse(candidate.providerIdentity);
    const url=new URL('https://api.geoapify.com/v2/place-details');
    url.searchParams.set('apiKey',this.key);url.searchParams.set('features','details');
    const original=candidate.providerIdentity;
    if(original){url.searchParams.set('osm_type',original.type);url.searchParams.set('osm_id',original.id);}
    else url.searchParams.set('id',candidate.id);
    const reply=z.object({features:z.array(z.object({properties:z.unknown()})).max(10)}).safeParse(await this.json(url,signal));
    if(!reply.success)return null;
    const matches=reply.data.features.flatMap(feature=>{
      const p=placeProperties.extend({feature_type:z.literal('details')}).safeParse(feature.properties);
      if(!p.success)return [];
      const identity=sourceIdentity(p.data);
      if(!identity?.wikidata||(original?identity.id!==original.id||identity.type!==original.type:p.data.place_id!==candidate.id)||
        normalizePlaceName(p.data.name)!==normalizePlaceName(candidate.name)||normalizePlaceName(p.data.formatted??'')!==normalizePlaceName(candidate.address!)||
        Math.abs(p.data.lat-candidate.lat!)>.0002||Math.abs(p.data.lon-candidate.lon!)>.0002)return [];
      return [osmIdentitySchema.parse(identity)];
    });
    return matches.length===1?matches[0]:null;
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
  async searchResolved(area: import('@fuzl/planning').PlaceArea, query: Pick<PlaceQuery,'radiusKm'|'category'>, signal: AbortSignal, ideas:readonly Exclude<PlaceQuery['category'],'any'>[] = []) {
    const url = new URL('https://api.geoapify.com/v2/places');
    const types=query.category==='any'&&ideas.length?ideas.map(type=>categories[type]).join(','):categories[query.category];
    url.searchParams.set('apiKey', this.key); url.searchParams.set('categories', types); url.searchParams.set('limit', '20'); url.searchParams.set('filter', `circle:${area.lon},${area.lat},${query.radiusKm * 1000}|countrycode:us`); url.searchParams.set('bias', `proximity:${area.lon},${area.lat}`);
    const data = z.object({ features: z.array(z.object({ properties: z.unknown() })).max(20) }).safeParse(await this.json(url, signal));
    if (!data.success) throw upstream();
    const retrievedAt = new Date(this.now()).toISOString();
    const candidates: PlaceCandidate[] = [];
    for (const feature of data.data.features) {
      // Unnamed POIs are not useful cards; malformed named records fail the search.
      if (typeof feature.properties === 'object' && feature.properties !== null && (!('name' in feature.properties) || feature.properties.name === null || feature.properties.name === '')) continue;
      const parsed = placeProperties.safeParse(feature.properties);
      if (!parsed.success) throw upstream();
      const p = parsed.data;
      const category = (Object.keys(categories) as (keyof typeof categories)[]).find(k => k !== 'any' && p.categories?.some(c => c === categories[k] || c.startsWith(categories[k] + '.'))) ?? 'any';
      const identity=sourceIdentity(p);
      const tags=z.object({sourcename:z.literal('openstreetmap'),raw:z.record(z.string(),z.unknown())}).safeParse(p.datasource);
      const raw=tags.success?tags.data.raw:null;
      // A free-entry tag on the exact attraction is admission evidence only.
      // It never establishes meal, equipment, parking, ticket or total costs.
      const freeEntry=!!identity&&['museum','park'].includes(category)&&raw?.fee==='no'&&
        !Object.keys(raw).some(key=>key==='charge'||key.startsWith('fee:')||key.startsWith('charge:'));
      const price=freeEntry?{amount:0,currency:'USD',basis:'per-person' as const,coverage:'admission-only' as const}:unknownPrice;
      const itemUrl=identity&&`https://www.openstreetmap.org/${({n:'node',w:'way',r:'relation'} as const)[identity.type]}/${identity.id}`;
      candidates.push(candidateSchema.parse({ ...(identity?{providerIdentity:identity}:{}),id: p.place_id, name: p.name, address: p.formatted ?? null, lat: p.lat, lon: p.lon, category, source: 'geoapify', sourceUrl: freeEntry&&itemUrl?itemUrl:`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`, retrievedAt, price, hours: unknownHours, city: p.city ?? p.town ?? p.village ?? p.municipality ?? null, state: p.state_code ?? p.state ?? null, timeZone: zoneSchema.safeParse(p.timezone?.name).success ? p.timezone!.name : null }));
    }
    return { area, candidates };
  }
}
