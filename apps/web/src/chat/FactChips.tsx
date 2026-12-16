import type { ChatThread,PlanningFact } from '@fuzl/planning';
import { budgetMeaning, moneyText } from '@fuzl/planning';
import {localClock} from './ChatDetails';

function label(fact:PlanningFact,summary:ChatThread['sharedSummary']){
  if(fact.kind==='budget'){
    const amount=budgetMeaning(fact,summary);
    return amount.amount===null?null:moneyText(amount.amount,amount.currency,false)+
      (amount.comparison==='maximum'?' max':amount.comparison==='minimum'?' minimum':amount.comparison==='exact'?' exact':'');
  }
  if(fact.kind==='schedule' && fact.exactDate){
    const date=new Date(fact.exactDate+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
    return [date,fact.startTime&&localClock(fact.startTime)+(fact.endTime?'–'+localClock(fact.endTime):'')].filter(Boolean).join(' · ');
  }
  if(fact.kind==='preference'&&fact.description)return fact.description.slice(0,65)+(fact.strength==='flexible'?' · flexible':'');
  return null;
}

export default function FactChips({thread,messageId,onPlan}:{thread:ChatThread;messageId:string;onPlan:()=>void}){
  const applied=thread.requests.find(request=>request.state==='applied'&&request.sharedVersion===thread.sharedVersion-1);
  if(!applied)return null;
  const summary=thread.sharedSummary;
  const sourceIds=new Set(Object.entries(applied.sourceMessages).filter(([,id])=>id===messageId).map(([source])=>source));
  const chips=summary.facts.filter(fact=>!fact.guest&&fact.extraction?.scope!=='historical'&&
    fact.sourceIds.some(id=>sourceIds.has(id))&&['budget','schedule','preference'].includes(fact.kind))
    .flatMap(fact=>{
      const value=label(fact,summary);
      return value?[{id:fact.id,value,title:fact.extraction&&!fact.extraction.reviewed?'Unreviewed':fact.status==='tentative'?'Tentative':fact.status==='confirmed'?'Confirmed':fact.status}]:[];
    }).slice(0,3);
  if(!chips.length)return null;
  return <details className="chat-fact-chips">
    <summary><strong>Fuzl noted</strong>{chips.map(chip=><span key={chip.id}>{chip.value} · {chip.title}</span>)}</summary>
    <button type="button" className="quiet" onClick={onPlan}>Review in Plan →</button>
  </details>;
}
