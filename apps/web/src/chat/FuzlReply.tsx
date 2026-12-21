import type { ChatRequest,ChatThread } from '@fuzl/planning';
import { Ideas,presentChatPlan } from './PlanCard';

export default function FuzlReply({request,thread,demo,onPlan,onDraft,onSource,onTime,onAsk}:{
  request:ChatRequest;thread:ChatThread;demo:boolean;onPlan:()=>void;onDraft:(text:string)=>void;onSource:(id:string)=>void;onTime?:()=>void;onAsk:(id:string)=>void;
}){
  if(request.state==='stale')return <><p>Chat or planning details changed after this reply.</p>
    <button className="quiet" onClick={onPlan}>View current plan →</button></>;
  if(request.answer){
    const answer=request.answer;
    return <><p>{answer.text}</p>
      {answer.choices.map(person=><button key={person.id} onClick={()=>onAsk(person.id)}>Ask about {person.name}</button>)}
      {answer.items.map(item=><div key={item.factId}><p>{item.text}</p>{item.sourceIds.map(source=>request.sourceMessages[source]&&
        <button className="quiet" key={source} onClick={()=>onSource(request.sourceMessages[source])}>Source →</button>)}</div>)}</>;
  }
  if(request.image)return <div className="chat-vision-reply">
    <strong>{demo?'Simulated image reading':'Image reading · review needed'}</strong>
    {request.image.observations.length ? <ul>{request.image.observations.map((entry,index)=><li key={index}>
      {entry.excerpt&&<q>{entry.excerpt}</q>} {entry.interpretation}{entry.clarity==='unclear'?' · unclear':''}
    </li>)}</ul>:<p>I couldn’t read a useful planning detail in this image.</p>}
    {request.image.followUp&&<p>{request.image.followUp}</p>}
    <button className="quiet" onClick={()=>onSource(request.image!.messageId)}>Open source →</button>
    {!!request.image.observations.length&&<button className="quiet" onClick={()=>onDraft('From the image (please check): '+request.image!.observations.map(item=>item.interpretation).join(' '))}>Draft a correction</button>}
  </div>;
  const plan=request.plan;
  if(!plan)return null;
  if (plan.venues) return <>
    <p>{plan.venues.kind === 'choose-area' ? plan.venues.message??'Choose the area to search.' : plan.venues.kind === 'choose-time' ? plan.venues.message :
      plan.venues.selected ? 'The organizer confirmed the shared plan.' :
      plan.venues.options.length ? `Found ${plan.venues.options.length} venues to compare.` : 'No eligible venues for this search.'}</p>
    {plan.extractionReused&&<small>Reused previously validated chat facts. Venue results were checked again.</small>}
    <button className="quiet fuzl-reply-chip" onClick={onPlan}>Open Plan →</button>
  </>;
  const idea=plan.proposal,details=presentChatPlan(thread,plan.summary,plan);
  return <>
    {demo&&<small>Simulated response</small>}
    <p><strong>{request.state==='applied'?'Applied by the organizer':idea?details.title:'Planning facts ready'}</strong></p>
    {idea&&<p>{idea.fit==='does-not-fit'?'This idea conflicts with a firm requirement.':idea.why} {details.date?details.when+'. ':''}{plan.followUp}</p>}
    {idea&&<Ideas plan={plan} thread={thread} demo={demo} brief onPlan={onPlan}/>}
    <div className="fuzl-reply-actions"><button className="quiet fuzl-reply-chip" onClick={onPlan}>View plan →</button>
    {onTime&&plan.summary.facts.some(f=>f.kind==='schedule'&&f.extraction?.scope!=='historical')&&<button className="quiet fuzl-reply-chip" onClick={onTime}>Change time</button>}
    {idea&&<button className="quiet fuzl-reply-chip" onClick={()=>onDraft(`What about ${idea.activity}?${details.date?' '+details.when+'.':''} ${plan.followUp}`)}>Draft group message</button>}</div>
  </>;
}
