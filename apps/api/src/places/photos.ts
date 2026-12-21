import { createHash } from 'node:crypto';
import { z } from 'zod';
import { normalizePlaceName, placeEvidence, straightLineKm, venuePhotoSchema } from '@fuzl/planning';
import type { ChatVenueResults, PhotoIdentity, PlaceCandidate, VenuePhoto } from '@fuzl/planning';

export const PHOTO_LIMITS={venues:3,files:6,budgetMs:5000,positiveMs:86400000,negativeMs:900000,cacheEntries:256,responseBytes:1500000,thumbWidth:640,thumbHeight:400} as const;
function createDeferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return{promise,resolve};}
const USER_AGENT='FuzlVenuePhotoBot/1.0 (https://github.com/JJaaace/Fuzl)';
export type PhotoIdentityLookup=(candidate:PlaceCandidate,signal:AbortSignal)=>Promise<PhotoIdentity|null>;
const textValue=z.object({value:z.string().max(20000)});
const statement=z.object({rank:z.enum(['normal','preferred','deprecated']).optional(),mainsnak:z.object({snaktype:z.string(),datavalue:z.object({value:z.unknown()}).optional()})});
const claims=z.record(z.string(),z.array(statement).max(100));
const mediaEntity=z.object({id:z.string(),statements:claims.optional()});
const entity=z.object({id:z.string(),lastrevid:z.number().int().positive(),labels:z.record(z.string(),textValue).optional(),aliases:z.record(z.string(),z.array(textValue).max(100)).optional(),claims});
const info=z.object({url:z.string().max(1000),descriptionurl:z.string().max(1000),thumburl:z.string().max(1000),thumbwidth:z.number().int(),thumbheight:z.number().int(),
  width:z.number().int(),height:z.number().int(),mime:z.enum(['image/jpeg','image/png','image/webp']),mediatype:z.literal('BITMAP'),sha1:z.string(),
  metadata:z.array(z.object({name:z.string(),value:z.unknown()})).max(250),extmetadata:z.record(z.string(),textValue)});
const page=z.object({pageid:z.number().int().positive(),title:z.string().max(400),missing:z.unknown().optional(),redirect:z.unknown().optional(),imageinfo:z.array(info).length(1)});
function values(rows:z.infer<typeof claims>|undefined,property:string){
  const active=(rows?.[property]??[]).filter(row=>row.rank!=='deprecated'&&row.mainsnak.snaktype==='value'&&row.mainsnak.datavalue);
  return (active.some(row=>row.rank==='preferred')?active.filter(row=>row.rank==='preferred'):active).map(row=>row.mainsnak.datavalue!.value);
}
function single(rows:z.infer<typeof claims>,property:string){const all=values(rows,property);return all.length===1?all[0]:undefined;}
// Brand/company/chain entities cannot identify a particular venue branch.
const nonVenues=new Set(['Q431289','Q783794','Q507619','Q18509232']);
const qid=z.object({id:z.string().regex(/^Q[1-9]\d*$/)});
const sameFile=(a:string,b:string)=>a.replaceAll('_',' ').normalize('NFC')===b.replaceAll('_',' ').normalize('NFC');
function plain(value:string){
  return value.replace(/<[^>]*>/g,'').replace(/&#(x[0-9a-f]+|\d+);/gi,(_m,code:string)=>{
    const n=code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):Number(code);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
  }).replace(/&(amp|quot|apos|lt|gt|nbsp);/g,(_m,key:string)=>({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '})[key]!).replace(/\s+/g,' ').trim();
}
const licenses:Record<string,string>={'CC BY 2.0':'https://creativecommons.org/licenses/by/2.0/','CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/','CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/','CC BY-SA 3.0':'https://creativecommons.org/licenses/by-sa/3.0/','CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/'};
type Entry={promise:Promise<VenuePhoto|null>;expires:number;pending:boolean};
type Work={key:string;candidate:PlaceCandidate;promise:Promise<VenuePhoto|null>;finish:(photo:VenuePhoto|null)=>void};
type Match={candidate:PlaceCandidate;identity:PhotoIdentity;entityRevision:number;filename:string};

/** Optional, read-only enrichment of NEW comparisons. No image binary proxy or scraping. */
export class VenuePhotos {
  private cache=new Map<string,Entry>();
  private wikiQueue:Promise<unknown>=Promise.resolve();
  private pausedUntil=0;
  constructor(private request:typeof fetch=fetch,private now=Date.now){}
  async enrich(comparison:ChatVenueResults,lookup:PhotoIdentityLookup|undefined,outer:AbortSignal,onRequest?:()=>void):Promise<ChatVenueResults>{
    if(!lookup||comparison.selected)return comparison;
    const owned:Work[]=[],waiting=new Map<string,Promise<VenuePhoto|null>>();
    for(const {candidate,photo} of comparison.options.slice(0,PHOTO_LIMITS.venues)){
      const detail=placeEvidence(candidate);
      if(photo||candidate.source!=='geoapify'||!candidate.address||candidate.lat===null||candidate.lon===null||detail.evidence.listingChanged||detail.addressConflict||detail.effective.address!==candidate.address)continue;
      const key=createHash('sha256').update(JSON.stringify([candidate.id,candidate.name,candidate.address,candidate.lat,candidate.lon,candidate.providerIdentity])).digest('hex');
      const existing=this.cache.get(key);
      if(existing&&(existing.pending||existing.expires>this.now())){waiting.set(candidate.id,existing.promise);continue;}
      const deferred=createDeferred<VenuePhoto|null>();
      this.cache.set(key,{promise:deferred.promise,expires:Infinity,pending:true});
      waiting.set(candidate.id,deferred.promise);owned.push({key,candidate,promise:deferred.promise,finish:deferred.resolve});
      while(this.cache.size>PHOTO_LIMITS.cacheEntries)this.cache.delete(this.cache.keys().next().value!);
    }
    const signal=AbortSignal.any([outer,AbortSignal.timeout(PHOTO_LIMITS.budgetMs)]);
    let settled=false;
    const settle=(photos=new Map<string,VenuePhoto>())=>{
      if(settled)return;settled=true;
      for(const work of owned){const photo=photos.get(work.candidate.id)??null;
        if(this.cache.get(work.key)?.promise===work.promise)this.cache.set(work.key,{promise:Promise.resolve(photo),expires:this.now()+(photo?PHOTO_LIMITS.positiveMs:PHOTO_LIMITS.negativeMs),pending:false});
        work.finish(photo);
      }
    };
    // A late source response cannot replace a timed-out result or extend a plan's wait.
    const stop=createDeferred<null>();const abort=()=>{settle();stop.resolve(null);};
    signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
    if(owned.length&&!signal.aborted)void this.resolve(owned,lookup,signal,onRequest).then(settle).catch(()=>settle());
    try{
      const resolved=new Map(await Promise.all([...waiting].map(async([id,promise])=>[id,await Promise.race([promise,stop.promise])] as const)));
      return {...comparison,options:comparison.options.map(option=>{
        const photo=resolved.get(option.candidate.id);return photo?{...option,photo}:option;
      })};
    }finally{signal.removeEventListener('abort',abort);}
  }
  private async json(host:'www.wikidata.org'|'commons.wikimedia.org',params:Record<string,string>,signal:AbortSignal,onRequest?:()=>void):Promise<unknown>{
    // Serialize Wikimedia requests and batch up to three items (API etiquette).
    const work=async()=>{
      signal.throwIfAborted();if(this.now()<this.pausedUntil)throw Error('Photo source paused');
      const url=new URL(`https://${host}/w/api.php`);
      for(const [key,value] of Object.entries({format:'json',formatversion:'2',maxlag:'5',...params}))url.searchParams.set(key,value);
      onRequest?.();
      const response=await this.request(url,{redirect:'error',signal,headers:{Accept:'application/json','User-Agent':USER_AGENT}});
      if(!response.ok){await response.body?.cancel();if(response.status===429||response.status===503){const retry=response.headers.get('retry-after')??'';const until=/^\d{1,7}$/.test(retry)?this.now()+Number(retry)*1000:Date.parse(retry);this.pausedUntil=Math.max(this.now()+PHOTO_LIMITS.negativeMs,Number.isFinite(until)?until:0);}throw Error('Photo source unavailable');}
      if(!response.headers.get('content-type')?.includes('json')||!response.body){await response.body?.cancel();throw Error('Photo response type');}
      const reader=response.body.getReader(),parts:Uint8Array[]=[];let bytes=0;
      try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>PHOTO_LIMITS.responseBytes)throw Error('Photo response size');parts.push(part.value);}const data=JSON.parse(Buffer.concat(parts).toString('utf8'));if(['maxlag','ratelimited'].includes(data?.error?.code)){this.pausedUntil=this.now()+PHOTO_LIMITS.negativeMs;throw Error('Photo source paused');}return data;}
      finally{await reader.cancel().catch(()=>{});}
    };
    const pending=this.wikiQueue.then(work,work);this.wikiQueue=pending.catch(()=>{});return pending;
  }
  private async resolve(work:Work[],lookup:PhotoIdentityLookup,signal:AbortSignal,onRequest?:()=>void){
    const output=new Map<string,VenuePhoto>();if(signal.aborted||this.now()<this.pausedUntil)return output;
    const identified=await Promise.all(work.map(async item=>({candidate:item.candidate,identity:await lookup(item.candidate,signal).catch(()=>null)})));
    const eligible=identified.filter((row):row is {candidate:PlaceCandidate;identity:PhotoIdentity}=>!!row.identity);
    if(!eligible.length)return output;
    const qids=[...new Set(eligible.map(row=>row.identity.wikidata))];
    const wikidata=z.object({entities:z.record(z.string(),z.unknown())}).parse(await this.json('www.wikidata.org',{action:'wbgetentities',ids:qids.join('|'),props:'info|labels|aliases|claims',languages:'en'},signal,onRequest));
    const matches:Match[]=[];
    for(const {candidate,identity} of eligible){
      // Two distinct listed branches pointing at one item are ambiguous.
      if(eligible.filter(row=>row.identity.wikidata===identity.wikidata).length!==1)continue;
      const item=entity.safeParse(wikidata.entities[identity.wikidata]);if(!item.success||item.data.id!==identity.wikidata)continue;
      if(values(item.data.claims,'P31').some(value=>nonVenues.has(qid.safeParse(value).data?.id??'')))continue;
      const names=[item.data.labels?.en?.value,...(item.data.aliases?.en??[]).map(alias=>alias.value)];
      if(!names.some(name=>name&&normalizePlaceName(name).replace(/^the /,'')===normalizePlaceName(candidate.name).replace(/^the /,'')))continue;
      const point=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),precision:z.number().positive().max(.0005),globe:z.literal('http://www.wikidata.org/entity/Q2')}).safeParse(single(item.data.claims,'P625'));
      const filenames=values(item.data.claims,'P18').slice(0,2).flatMap(value=>{const file=z.string().min(1).max(300).regex(/^[^|/#\\]+\.(jpe?g|png|webp)$/i).safeParse(value);return file.success?[file.data]:[];});
      if(!point.success||!filenames.length)continue;
      const distance=straightLineKm({label:'Photo identity',lat:point.data.latitude,lon:point.data.longitude,timeZone:null},candidate);
      if(distance===null||distance>.08)continue;
      for(const filename of filenames)matches.push({candidate,identity,entityRevision:item.data.lastrevid,filename});
    }
    if(!matches.length)return output;
    const metadata=z.object({query:z.object({pages:z.array(z.unknown()).max(PHOTO_LIMITS.files)})}).parse(await this.json('commons.wikimedia.org',{
      action:'query',titles:[...new Set(matches.map(match=>'File:'+match.filename))].join('|'),prop:'imageinfo',iiprop:'url|size|mime|mediatype|sha1|metadata|extmetadata',
      iiurlwidth:String(PHOTO_LIMITS.thumbWidth),iiurlheight:String(PHOTO_LIMITS.thumbHeight),iimetadataversion:'latest',
      iiextmetadatalanguage:'en',iiextmetadatafilter:'Artist|Credit|LicenseShortName|LicenseUrl|UsageTerms|Restrictions|ImageDescription|Categories|ObjectName',
    },signal,onRequest));
    const pages=metadata.query.pages.flatMap(raw=>{const parsed=page.safeParse(raw);return parsed.success&&parsed.data.missing===undefined&&parsed.data.redirect===undefined?[parsed.data]:[];});
    if(!pages.length)return output;
    const mediainfo=z.object({entities:z.record(z.string(),z.unknown())}).parse(await this.json('commons.wikimedia.org',{action:'wbgetentities',ids:pages.map(row=>'M'+row.pageid).join('|'),props:'claims'},signal,onRequest));
    for(const match of matches){
      if(output.has(match.candidate.id))continue;
      const found=pages.filter(row=>sameFile(row.title,'File:'+match.filename));if(found.length!==1)continue;
      const file=found[0],image=file.imageinfo[0],media=mediaEntity.safeParse(mediainfo.entities['M'+file.pageid]);
      if(!media.success||media.data.id!=='M'+file.pageid)continue;
      const depicted=values(media.data.statements,'P180'),depictsChecked=depicted.some(value=>qid.safeParse(value).data?.id===match.identity.wikidata);
      // P18 already links this photo to the exact venue. If Commons supplies a
      // depicts claim as well, it must agree rather than name a different subject.
      if(depicted.length&&!depictsChecked)continue;
      const structured=values(media.data.statements,'P31').some(value=>qid.safeParse(value).data?.id==='Q125191');
      const camera=['Make','Model','DateTimeOriginal'].every(name=>image.metadata.some(row=>row.name===name&&typeof row.value==='string'&&row.value.trim()));
      if(!structured&&!camera)continue;
      const meta=image.extmetadata,get=(key:string)=>plain(meta[key]?.value??'');
      const suspect=JSON.stringify([image.metadata,get('Categories'),get('ImageDescription'),get('ObjectName'),file.title]);
      if(/\b(ai[- ](?:generated|assisted)|(?:generated|modified) by ai|midjourney|dall[-· ]?e|stable diffusion|computer[- ]generated|rendering|illustration|drawing|painting|stock photo|logo)\b/i.test(suspect)||get('Restrictions')||/non.?commercial|no.?derivatives|all rights reserved|permission required/i.test(get('UsageTerms')))continue;
      const license=get('LicenseShortName')==='CC0'?'CC0 1.0':get('LicenseShortName'),licenseUrl=get('LicenseUrl').replace(/^http:/,'https:').replace(/\/?$/,'/');
      if(!licenses[license]||licenses[license]!==licenseUrl||!get('Artist')||get('UsageTerms').length>1000||
        image.width<320||image.height<180||image.thumbwidth<160||image.thumbheight<100||image.thumbwidth>960||image.thumbheight>640||image.thumbwidth>image.width||image.thumbheight>image.height||Math.abs((image.width/image.height)/(image.thumbwidth/image.thumbheight)-1)>.02)continue;
      const checked=venuePhotoSchema.safeParse({image:image.url,source:image.descriptionurl,thumbnail:image.thumburl,width:image.thumbwidth,height:image.thumbheight,
        credit:get('Artist'),license,creditLine:[get('Credit'),get('UsageTerms')].filter(Boolean).join(' · '),
        match:{venue:{id:match.candidate.id,name:match.candidate.name,address:match.candidate.address!,lat:match.candidate.lat!,lon:match.candidate.lon!},
          method:'wikidata-commons',resolvedAt:new Date(this.now()).toISOString(),identity:match.identity,entityRevision:match.entityRevision,commonsPageId:file.pageid,fileSha1:image.sha1,depictsChecked,photographEvidence:structured?'structured-photo':'camera-metadata'},
      });
      if(checked.success)output.set(match.candidate.id,checked.data);
    }
    return output;
  }
}
const venuePhotos=new VenuePhotos();
export const enrichVenuePhotos=(comparison:ChatVenueResults,lookup:PhotoIdentityLookup|undefined,signal:AbortSignal,onRequest?:()=>void)=>venuePhotos.enrich(comparison,lookup,signal,onRequest);
