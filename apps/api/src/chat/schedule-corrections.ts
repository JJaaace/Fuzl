import {participantForFact,venueDateHints} from '@fuzl/planning';
import type {PlanningSummary,PlanningFact} from '@fuzl/planning';
/** Reconcile a complete, explicit own-time correction within the working proposal only. */
export function reconcileNativeSchedules(input:PlanningSummary,sourceMap:Record<string,string>,messages:{id:string;memberId:string|null;sequence:number}[],referenceDate:string){
 const summary=structuredClone(input),native=new Map(messages.map(message=>[message.id,message]));
 const evidence=(fact:PlanningFact)=>{
  if(!fact.id.startsWith('cf-')||!fact.sourceIds.length||fact.sourceIds.some(id=>!id.startsWith('cs-')))return null;
  const rows=fact.sourceIds.map(id=>native.get(sourceMap[id]));
  if(rows.some(row=>!row?.memberId)||new Set(rows.map(row=>row!.memberId)).size!==1)return null;
  const person=participantForFact(fact,summary);if(!person)return null;
  return{person,sender:rows[0]!.memberId,sequence:Math.max(...rows.map(row=>row!.sequence))};
 };
 for(const fact of summary.facts){
  if(fact.kind!=='schedule'||fact.extraction?.scope!=='current'||fact.status==='conflicting'||!fact.startTime||!fact.endTime||!venueDateHints(fact,summary,referenceDate).length)continue;
  const next=evidence(fact);if(!next)continue;
  const quotes=fact.sourceIds.map(id=>summary.sources.find(source=>source.id===id)?.text??'').join(' ');
  if(!/\b(?:ignore my old (?:time|availability)|my (?:new|updated) availability)\b/i.test(quotes))continue;
  for(const old of summary.facts){
   if(old===fact||old.kind!=='schedule'||old.extraction?.scope==='historical')continue;
   const previous=evidence(old);
   if(!previous||previous.person!==next.person||previous.sender!==next.sender||previous.sequence>=next.sequence)continue;
   old.extraction={reviewed:old.extraction?.reviewed??false,reportedStatus:old.extraction?.reportedStatus??old.status,supersedes:old.extraction?.supersedes??[],scope:'historical',uncertainty:'This sender explicitly replaced their earlier availability; the original source is retained.'};
   fact.extraction.supersedes=[...new Set([...fact.extraction.supersedes,old.id])];
  }
 }
 return summary;
}
