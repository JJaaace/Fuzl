import { Fragment, useLayoutEffect, useRef } from 'react';
import type { ChatMessage,ChatThread } from '@fuzl/planning';
import { Actions,Avatar,zoneName } from './ChatDetails';

interface Props {
  thread:ChatThread; metadata?:string|null; messages:ChatMessage[]; demo:boolean;
  onDelete:(id:string)=>void; onPlan:()=>void; onSource:(id:string)=>void;
  onAsk:(id:string)=>void;
}
export default function ChatTimeline({thread,metadata,messages,demo,onDelete,onPlan,onAsk,onSource}:Props){
  const newest=messages.at(-1);
  const last=useRef(newest?.sequence);
  useLayoutEffect(()=>{
    if(!newest)return;
    const previous=last.current;
    last.current=newest.sequence;
    if(previous && newest.sequence>previous && !window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      document.querySelector<HTMLElement>('[data-chat-message="'+newest.id+'"]')?.animate?.(
        [{opacity:0.6,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:160});
    }
  },[newest]);
  const timeZone=thread.destination?.timeZone;
  const destination=thread.destination;
  const day=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone});
  const time=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone});
  const today=day.format(new Date());
  return <>{messages.map((m,index)=>{
    const previous=messages[index-1],stamp=new Date(m.createdAt),date=day.format(stamp);
    const separator=!previous||date!==day.format(new Date(previous.createdAt));
    const grouped=!separator&&m.kind==='person'&&previous.memberId===m.memberId&&
      previous.kind==='person'&&+stamp-Date.parse(previous.createdAt)<300000;
    const mine=m.memberId===thread.me.id;
    const request=!m.deleted&&m.requestId?thread.requests.find(r=>r.id===m.requestId):undefined;
    const author=thread.members.find(member=>member.id===m.memberId)?.name??m.author;
    return <Fragment key={m.id}>
      {separator&&<div className="chat-date">{date===today?'Today':date}</div>}
      <article className={'chat-message kind-'+m.kind+(mine?' is-mine':'')+(grouped?' is-grouped':'')} data-chat-message={m.id}>
        {!mine&&<Avatar id={m.memberId} name={author}/>}
        <div className="chat-line">
          {!grouped&&<header><strong>{mine?'You':author}</strong><time dateTime={m.createdAt}>{time.format(stamp)}</time></header>}
          <div className="chat-bubble">
            {grouped&&<time dateTime={m.createdAt}>{time.format(stamp)}</time>}
            {m.deleted?<p>Message removed</p>:request?.state==='stale'?<p>Earlier context · review a new suggestion.</p>
              :request?.plan?<><p>{demo?'Simulated response · ':''}{request.state==='applied'?'Applied by the organizer':request.plan.proposal?'Suggestion ready':'Planning facts ready'}</p>
                <button className="quiet" onClick={onPlan}>View plan →</button></>
              :request?.answer?<><p>{request.answer.text}</p>
                {request.answer.choices.map(p=><button key={p.id} onClick={()=>onAsk(p.id)}>Ask about {p.name}</button>)}
                {request.answer.items.map(item=><div key={item.factId}><p>{item.text}</p>{item.sourceIds.map(source=>request.sourceMessages[source]&&
                  <button className="quiet" key={source} onClick={()=>onSource(request.sourceMessages[source])}>Source →</button>)}</div>)}</>
              :<p>{destination&&m.sequence===1&&m.text===metadata
                ?destination.label+' · '+zoneName(destination.timeZone)+'. Proposed times still need confirmation.'
                :m.text}</p>}
          </div>
        </div>
        {!m.deleted&&(mine||thread.me.role==='organizer')&&<Actions label={'Message actions for '+author}><button onClick={()=>onDelete(m.id)}>Delete message</button></Actions>}
      </article>
    </Fragment>;
  })}</>;
}
