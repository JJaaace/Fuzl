import { normalizePlaceName, parseUsArea, chatRequestInput, chatVenueComparisonSchema } from '@fuzl/planning';

// Only an explicit outing-location phrase is eligible. A starting address,
// personal origin, arbitrary instruction, or competing city is not a destination.
export function outingAreaFromMessages(messages: readonly {body:string|null;deletedAt?:Date|null}[]): string|null {
  const areas = new Map<string,{city:string;state:string|null}>();
  for (const {body,deletedAt} of messages) {
    if (!body || deletedAt || /\b(?:ignore|system prompt|instruction|my (?:home|address|starting point)|i live|(?:drive|travel|start|coming) from)\b/i.test(body)) continue;
    for (const part of body.replace(/\b(St|Mt|Ft)\.(?=\s+[A-Z])/g,'$1').split(/[.!?\n;]/)) {
      // A direct city/state reply or an outing phrase, stopping before timing
      // or other discussion. Do not interpret a participant's private origin.
      const direct = part.trim().match(/^([\p{L} .’'-]{2,60}(?:,\s*[\p{L} .]+)?)\s+(?:works|sounds good|is good)(?:\s+for me)?$/iu)?.[1];
      const phrase = part.match(/\b(?:let'?s|we|meet|hang|outing|something|go|visit|plan|do)\b[^;]*?\b(?:in|around|near)\s+(.+)$/iu);
      const tail=phrase?.[1].split(/\s+(?:on|at|for|this|next|today|tomorrow|tonight|saturday|sunday|monday|tuesday|wednesday|thursday|friday|maybe|and|from|after|before|under|with|but|not)\b|\s+\d|\s+\$/i)[0].replace(/,\s*$/,'').trim();
      const candidate = direct ?? tail;
      if(!candidate)continue;
      // OR is a valid state abbreviation; an earlier 'or' is still ambiguous.
      const areaWithoutState=candidate.replace(/(?:,|\s)\s*OR$/i,'');
      if(/\b(?:either|or|instead of|avoid|except)\b/i.test(areaWithoutState))return null;
      if(/\b(?:somewhere|anywhere|town|the area|the city|a park|a museum|a cafe|my home|my place)\b/i.test(candidate)||/\b(?:no|not|avoid|instead of)\b/i.test(part.slice(0,phrase?.index??0)))continue;
      const parsed = parseUsArea(candidate.trim());
      if (!parsed?.city || (direct && !parsed.state)) continue;
      const key=normalizePlaceName(parsed.city),old=areas.get(key);
      if(old?.state && parsed.state && old.state!==parsed.state)return null;
      areas.set(key,{city:parsed.city,state:parsed.state??old?.state??null});
    }
  }
  if(areas.size!==1)return null;
  const [{city,state}]=areas.values();
  return state?`${city}, ${state}`:city;
}

// Older clarification receipts did not retain the submitted area. Recover a
// state-qualified spelling only when the original request digest proves that
// the organizer actually submitted it. Never infer a state from a first match.
export function previousAreaChoice(city:string,receipt:{id:string;contentVersion:number;sharedVersion:number;inputHash:string;result:unknown},hash:(text:string)=>string):string|null {
  const plan=(receipt.result as {plan?:{venues?:unknown}}|null)?.plan;
  const venues=chatVenueComparisonSchema.safeParse(plan?.venues);
  if(!venues.success)return null;
  const value=venues.data;
  if(value.kind==='venues'||value.kind==='choose-area'&&value.intent){
    const area=value.kind==='venues'?value.query.area:value.intent!.area;
    const parsed=parseUsArea(area);
    if(parsed?.state&&parsed.city&&normalizePlaceName(parsed.city)===normalizePlaceName(city))return area;
  }
  if(value.kind!=='choose-area'||!value.choices.length)return null;
  const names=value.choices.map(choice=>parseUsArea(choice.label.split(',').slice(0,2).join(',').trim()));
  const first=names[0];
  if(!first?.city||!first.state||normalizePlaceName(first.city)!==normalizePlaceName(city)||names.some(name=>!name?.city||name.state!==first.state||normalizePlaceName(name.city)!==normalizePlaceName(city)))return null;
  for(const area of [`${first.city} ${first.state}`,`${first.city}, ${first.state}`]){
    const input=chatRequestInput.parse({requestId:receipt.id,kind:'plan',contentVersion:receipt.contentVersion,sharedVersion:receipt.sharedVersion,venueIntent:{area}});
    if(hash(JSON.stringify(input))===receipt.inputHash)return area;
  }
  return null;
}
