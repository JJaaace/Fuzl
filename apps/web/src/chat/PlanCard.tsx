import {useState} from 'react';
import type { ChatPlan, ChatThread, PlanningSummary } from '@fuzl/planning';
import { moneyText, proposalWindow, sharedBudgetCeiling, shortlistPlace, newRecordId } from '@fuzl/planning';
import { useShortlist } from '../ballots/context';
import OutingArt from '../planning/OutingArt';
import { localClock, zoneName } from './ChatDetails';

export function presentChatPlan(thread:ChatThread,summary:PlanningSummary,plan?:ChatPlan|null){
  const suggestion=plan?.proposal,window=proposalWindow(summary),limit=sharedBudgetCeiling(summary);
  const activity=summary.facts.find(f=>f.kind==='activity'&&f.extraction?.scope!=='historical');
  const title=suggestion?.activity??(activity?.kind==='activity'?activity.description:null)??'Outing details';
  const {date,start,end}=window;
  const dateLabel=date?new Date(date+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):'Date to decide';
  const preference=summary.facts.find(f=>f.kind==='preference'&&!f.guest&&f.description&&
    f.status!=='conflicting'&&f.extraction?.scope!=='historical');
  return {
    title,date,when:[dateLabel,start&&localClock(start)+(end?' – '+localClock(end):''),start&&zoneName(thread.destination?.timeZone),start&&'timing to confirm'].filter(Boolean).join(' · '),
    where:[thread.destination?.label,'venue undecided'].filter(Boolean).join(' · '),
    ceiling:limit.amount===null?null:moneyText(limit.amount,limit.currency,true),
    vibe:preference?.kind==='preference'?preference.description+(preference.strength==='flexible'?' · flexible':''):null,
  };
}

export default function PlanCard({thread,summary,plan,applied=false,children}:{
  thread:ChatThread;summary:PlanningSummary;plan?:ChatPlan|null;applied?:boolean;children?:React.ReactNode
}){
  const suggestion=plan?.proposal,{title,when,where,ceiling}=presentChatPlan(thread,summary,plan);
  const issues=summary.questions.filter(q=>!q.resolution && (!q.relatedFactIds.length||q.relatedFactIds.some(id=>summary.facts.some(f=>f.id===id&&f.extraction?.scope!=='historical'))));
  const selected=plan?.suggestions.find(item=>item.candidate.name===suggestion?.activityType);
  return <article className="chat-plan-card">
    <div className="chat-card-intro">
      <div><span>{applied?'Applied · revision '+thread.sharedVersion:suggestion?'Suggested':'Facts to review'}</span>
        <h2 tabIndex={-1}>{title}</h2>
        <p>{applied?'Shared by the organizer. Nothing booked.':suggestion?.why??'Review the shared facts before deciding on an outing.'}</p>
      </div>
      <OutingArt kind={selected?.candidate.category??'any'}/>
    </div>
    <dl>
      <div><dt>When</dt><dd>{when}</dd></div>
      <div><dt>Where</dt><dd>{where}</dd></div>
      <div><dt>Cost</dt><dd>Price unknown{ceiling&&' · '+ceiling+' cap'}</dd></div>
    </dl>
    {suggestion?.fit==='does-not-fit'&&<p role="alert">This suggestion conflicts with current requirements. Review them before choosing another idea.</p>}
    {issues.length>0&&<div className="chat-questions"><strong>Still open</strong><p>{issues[0].text}</p>
      {issues.length>1&&<details><summary>{issues.length-1} more {issues.length===2?'question':'questions'}</summary>
        {issues.slice(1).map(q=><p key={q.id}>{q.text}</p>)}</details>}</div>}
    {children}
  </article>;
}

export function Ideas({plan,thread,demo,brief=false,onPlan}:{plan:ChatPlan;thread:ChatThread;demo:boolean;brief?:boolean;onPlan?:()=>void}){
  const add=useShortlist();
  const [expanded,setExpanded]=useState(false);
  const options=brief?plan.suggestions.filter(item=>item.status!=='does-not-fit'):plan.suggestions;
  return <div className="chat-ideas"><p className="note chat-ideas-note">General ideas — choose a location to find actual places.</p>{options.slice(0,brief&&!expanded?2:3).map(item=><div className="chat-idea" key={item.candidate.id}>
    <OutingArt kind={item.candidate.category}/><strong>{item.candidate.name}</strong>
    <p>{item.status==='does-not-fit'?'Excluded by firm checks':item.candidate.category==='any'?'An activity to consider.':`A ${item.candidate.category} outing to consider.`}</p>
    {thread.me.role!=='organizer'&&thread.destination&&<a href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(item.candidate.name+' '+thread.destination.label)} target="_blank" rel="noreferrer">Search in {thread.destination.label} ↗</a>}
    {thread.me.role==='organizer'&&<button disabled={item.status==='does-not-fit'} onClick={()=>{add?.(()=>{
      const choice=shortlistPlace(item,newRecordId());
      return {...choice,kind:'idea',sample:demo,unresolved:['General idea, no venue researched',...choice.unresolved].slice(0,12)};
    });onPlan?.();}}>{brief?'Add to plan':'Add to shortlist'}</button>}
  </div>)}{brief&&options.length>2&&<button className="quiet" onClick={()=>setExpanded(!expanded)}>{expanded?'Show fewer':'Show more'}</button>}</div>;
}
