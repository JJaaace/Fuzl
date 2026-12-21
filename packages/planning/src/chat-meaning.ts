import type { PlanningFact, PlanningSummary } from './model.js';

type Budget = Extract<PlanningFact, {kind:'budget'}>;
type Member = {id:string; displayName?:string; name?:string};
type Comparison = 'maximum'|'minimum'|'exact'|'unknown';

// Source quotes stay immutable. Do not change the semantics of imported budgets.
export function budgetMeaning(fact: Budget, summary: PlanningSummary) {
  const native = fact.id.startsWith('cf-') || fact.sourceIds.some(id=>id.startsWith('cs-'));
  const source = fact.sourceIds.map(id=>summary.sources.find(s=>s.id===id)?.text ?? '').join(' ');
  const minimum = /\b(at least|minimum|no less than)\b/i.test(source);
  const exact = /\b(exactly|fixed (?:cost|amount)|must cost)\b/i.test(source);
  const maximum = /\b(max(?:imum)?|at most|up to|no more than|not over|go over|cap|ceiling|can only spend)\b/i.test(source);
  const comparison: Comparison = !native ? 'maximum'
    : minimum && !exact && !maximum ? 'minimum'
    : exact && !minimum && !maximum ? 'exact'
    : !minimum && !exact && (maximum || /\b(budget|limit|under)\b/i.test(source)) ? 'maximum' : 'unknown';
  const group = /\b(group (total|budget)|total for|whole group|for (everyone|all of us)|combined|altogether|total budget|in total)\b/i.test(source);
  const basis = native && group ? 'group-total' : 'per-person';
  // An omitted currency differs from an explicit unknown or an unparsed foreign currency.
  const other = /[€£¥₹]|\b(?:EUR|GBP|CAD|AUD|JPY|CHF|INR|NZD|MXN|euros?|pounds?|pesos?|yen)\b/i.test(source) || /\b(?!USD)[A-Z]{3}\s*\d|\d\s*(?!USD)[A-Z]{3}\b/.test(source);
  const defaulted = native && fact.amount !== null && fact.currency === null && !other &&
    !/currency.{0,25}(unknown|unclear|unsure)|(?:unknown|unclear) currency/i.test(source);
  return {amount:fact.amount, currency:defaulted?'USD':fact.currency, comparison, basis, defaulted, native};
}

function person(f: Budget, summary: PlanningSummary) {
  const subject=f.subject;
  return subject.kind==='participant' ? subject.participantId : subject.kind==='speaker'
    ? summary.speakers.find(s=>s.id===subject.speakerId)?.participantId : null;
}
function personalCap(f: Budget, summary: PlanningSummary) {
  const m=budgetMeaning(f,summary);
  return f.strength==='firm' && (!f.extraction || f.extraction.scope==='current') &&
    !!person(f,summary) && m.comparison==='maximum' && m.basis==='per-person' &&
    m.amount!==null && m.currency!==null;
}
export function sharedBudgetCeiling(summary: PlanningSummary) {
  const caps=summary.facts.filter((f):f is Budget=>f.kind==='budget' && f.status!=='conflicting' && personalCap(f,summary));
  const currencies=new Set(caps.map(f=>budgetMeaning(f,summary).currency));
  return currencies.size===1 ? {amount:Math.min(...caps.map(f=>f.amount!)),currency:[...currencies][0]}
    : {amount:null,currency:null};
}

export function nativeNames(text:string, members:readonly Member[]) {
  return text.replace(/\bMember_([a-f\d-]+)\b/gi,(_,id:string)=>{
    const compact=id.replaceAll('-','').toLowerCase();
    const member=compact.length===32 ? members.find(m=>m.id.replaceAll('-','').toLowerCase()===compact) : undefined;
    return member?.displayName?.trim() || member?.name?.trim() || 'Participant';
  }).replace(/\bMember_\w+\b/gi,'Participant');
}
export function normalizeNativeMeaning(input:PlanningSummary,members:readonly Member[]) {
  const summary=structuredClone(input);
  const display=(text:string)=>nativeNames(text,members).slice(0,600);
  for(const speaker of summary.speakers)speaker.label=display(speaker.label);
  for(const p of summary.participants)if(p.name)p.name=display(p.name);
  for(const f of summary.facts){
    if('description' in f && f.description)f.description=display(f.description);
    if(f.kind==='travel' && f.mode)f.mode=display(f.mode);
    if(f.extraction)f.extraction.uncertainty=display(f.extraction.uncertainty);
  }
  for(const q of summary.questions){
    q.text=display(q.text);
    if(q.resolution){q.resolution=display(q.resolution);continue;}
    if(q.kind!=='conflict')continue;
    const budgets=summary.facts.filter((f):f is Budget=>f.kind==='budget' && q.relatedFactIds.includes(f.id));
    // Never reclassify a same-person correction, mixed issue or reviewed decision.
    if(budgets.length<2 || budgets.length!==q.relatedFactIds.length ||
       new Set(budgets.map(f=>person(f,summary))).size!==budgets.length ||
       !budgets.every(f=>f.extraction && !f.extraction.reviewed && personalCap(f,summary)) ||
       new Set(budgets.map(f=>budgetMeaning(f,summary).currency)).size!==1)continue;
    for(const f of budgets){
      if(f.status==='conflicting'){
        f.status='proposed';
        if(f.extraction)f.extraction.uncertainty='Different personal caps are compatible. Check the actual cost against each limit.';
      }
    }
    q.kind='missing';
    q.text='What is the total price per person, including fees?';
  }
  return summary;
}
export function sourceDisplayText(source:{speakerId:string;text:string},summary:PlanningSummary) {
  if(!source.speakerId.startsWith('csp-'))return source.text;
  const speaker=summary.speakers.find(s=>s.id===source.speakerId);
  const match=/^\s*Member_[a-f\d]{32}:\s*(.*)$/is.exec(source.text);
  if(!match)return nativeNames(source.text,[]);
  let text=match[1];
  try{const value=JSON.parse(text);if(typeof value==='string')text=value;}catch{/* partial quote */}
  return (speaker?.label&&!/^Member_/i.test(speaker.label)?speaker.label:'Participant')+': '+nativeNames(text,[]);
}
