import FactEditor from '../planning/FactEditor';
import PlanCard,{Ideas} from './PlanCard';
import Logo from '../ui/Logo';
import PlanExperience,{PlanSkeleton} from './PlanExperience';
import Icon from '../ui/Icon';
import RemovePlanDialog from './RemovePlanDialog';
import type { ChatVenueIntent } from '@fuzl/planning';
import ChatVenueCards from './ChatVenueCards';
import AvailabilityConflict from './AvailabilityConflict';
import { useEffect,useImperativeHandle,useRef,useState } from 'react';
import { newRecordId,savedSummarySchema,chatRequestResultSchema } from '@fuzl/planning';
import type { ChatThread,ChatRequest,PlanningSummary,SavedSession } from '@fuzl/planning';
import SummaryReview from '../planning/SummaryReview';
import OrganizerBallot from '../ballots/OrganizerBallot';
import { useShortlistDraft } from '../ballots/context';
import type { ChatClient } from './client';
export default function ChatPlanPanel({revealRequestId,thread,client,proposal,onRefresh,demo=false,onChat,timing,loaded,loadError,onOpenSession,active,onSearch,onRefine,onArea,canResolve,hasIssue,onPeople}:{revealRequestId?:string;onPeople?:()=>void;hasIssue?:boolean;active?:boolean;onSearch?:()=>void;onRefine?:(query?:ChatVenueIntent, time?:{date:string;start:string})=>void;onArea?:(id:string)=>void;canResolve?:boolean;loaded:SavedSession|null;loadError:string;onOpenSession?:(saved:SavedSession)=>void;timing?:React.RefObject<(()=>void)|null>;onChat:()=>void;thread:ChatThread;client:ChatClient;proposal:ChatRequest|null;onRefresh:()=>Promise<void>;demo?:boolean}){
  const [working,setWorking]=useState<{requestId:string;summary:PlanningSummary;venueId?:string}|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[approved,setApproved]=useState(false);
  const [removal,setRemoval]=useState<{id:string;requestId:string;sharedVersion:number;contentVersion:number}|null>(null);
  const [timeId,setTimeId]=useState<string|null>(null);
  const approvalHeading=useRef<HTMLHeadingElement|null>(null);
  const edits=useRef(0),life=useRef<AbortController|null>(null),shortlist=useShortlistDraft()!;
  const current=proposal&&proposal.plan&&proposal.state==='ready'&&proposal.contentVersion===thread.contentVersion&&proposal.sharedVersion===thread.sharedVersion?proposal:null;
  useEffect(()=>{const controller=new AbortController();life.current=controller;return()=>controller.abort();},[client,thread.sessionId,thread.sharedVersion,thread.me.role]);
  useEffect(()=>{if(!working)return;const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[working]);
  const owner=thread.me.role==='organizer';
  const appliedRequest=!thread.currentPlanRemoved?thread.requests.find(r=>r.state==='applied'&&r.sharedVersion===thread.sharedVersion-1):undefined;
  const applied=appliedRequest?.plan;
  const retained=thread.confirmedVenue?.comparison;
  const selected=retained?.kind==='venues'?retained:applied?.venues?.kind==='venues'&&applied.venues.selected?applied.venues:null;
  const selectedRequestId=thread.confirmedVenue?.requestId??appliedRequest?.id;
  const hasShared=!thread.currentPlanRemoved&&thread.sharedVersion>0&&!!(applied||thread.sharedSummary.facts.length);
  const choices=current?.plan??applied;
  const comparison=current?.plan?.venues;
  const alternative=comparison?.kind==='choose-time'?comparison.alternative:undefined;
  const summary=working?.summary??thread.sharedSummary;
  function review(changeTime=false, venueId?:string){
    if(!current?.plan)return;
    if(working&&working.requestId!==current.id&&!window.confirm('Replace the unapplied plan edits with this suggestion?'))return;
    const next=working?.requestId===current.id?working.summary:structuredClone(current.plan.summary);
    setWorking({requestId:current.id,summary:next,venueId});setApproved(false);setMessage('');
    const schedule=changeTime?next.facts.find(fact=>fact.kind==='schedule'&&fact.extraction?.scope!=='historical'):null;
    setTimeId(schedule?.id??null);
    requestAnimationFrame(()=>{
      const target=approvalHeading.current?.parentElement?.querySelector<HTMLInputElement>('input[type=date]')??approvalHeading.current;
      target?.focus();target?.scrollIntoView?.({block:'start'});
    });
  }
  useImperativeHandle(timing,()=>()=>review(true));
  const chosen=current?.plan?.venues?.kind==='venues'&&working?.venueId
    ?current.plan.venues.options.find(option=>option.candidate.id===working.venueId):null;
  const timeFact=working?.summary.facts.find(fact=>fact.id===timeId);
  return <PlanExperience fresh={revealRequestId===current?.id} active={active??true} optionsKey={!hasIssue&&comparison?.kind==='venues'&&comparison.options.length&&!comparison.selected?`${thread.id}:${current!.id}`:undefined}><div className="chat-plan-editor" data-venues={current?.plan?.venues?.kind==='venues'||!!selected} onInputCapture={()=>{edits.current++;}}>
    {selected&&selectedRequestId?<details className="chat-current-plan"><summary><span className="plan-ticket-stub"><Icon name="check"/><span>Locked</span></span><div><span>Current plan</span><strong>{selected.options.find(option=>option.candidate.id===selected.selected)?.candidate.name}</strong><small>Confirmed · Nothing booked</small></div><span className="plan-ticket-view">View plan →</span></summary>
      {owner&&<button className="quiet" disabled={busy||!!working} onClick={()=>{setMessage('');setRemoval({id:newRecordId(),requestId:selectedRequestId,sharedVersion:thread.sharedVersion,contentVersion:thread.contentVersion});}}>Remove current plan</button>}
      <ChatVenueCards demo={demo} key={`${selectedRequestId}:${thread.me.id}`} comparison={selected} thread={thread} client={client} requestId={selectedRequestId} active={active}/></details>:
      hasShared&&<PlanCard thread={thread} summary={thread.sharedSummary} plan={applied} applied/>}
    {owner&&hasShared&&!selected&&appliedRequest&&<button className="quiet" disabled={busy||!!working} onClick={()=>setRemoval({id:newRecordId(),requestId:appliedRequest.id,sharedVersion:thread.sharedVersion,contentVersion:thread.contentVersion})}>Remove current plan</button>}
    {removal&&<RemovePlanDialog busy={busy} error={message} onCancel={()=>{if(!busy)setRemoval(null);}} onConfirm={()=>{
      if(busy)return;setBusy(true);setMessage('');void client.call(`/threads/${thread.id}/plan/remove`,'POST',{...removal,confirmed:true},life.current?.signal).then(async()=>{setWorking(null);setRemoval(null);setMessage('Current plan removed. Chat, planning facts and plan history were kept.');await onRefresh();}).catch(error=>setMessage(error instanceof Error?error.message:'Could not remove the plan. Refresh before trying again.')).finally(()=>setBusy(false));
    }}/>}
    {thread.currentPlanRemoved&&<p role="status" className="note">No current plan. Previous choices remain in history; your group’s planning facts are kept.</p>}
    {!hasShared&&!current&&!working&&!hasIssue&&proposal?.state!=='pending'&&<div className="chat-empty"><Logo size={48}/>
      <h2 tabIndex={-1}>Your plan starts in the chat.</h2>
      <p>Discuss a few ideas, then ask Fuzl to bring them together.</p>
      <button className="primary" onClick={onSearch??onChat}>{onSearch?'Make a plan':'Return to chat'}</button></div>}
    {proposal?.state==='pending'&&<PlanSkeleton/>}
    {proposal?.state==='stale'&&<p role="status">The conversation changed. Request a fresh suggestion from Chat.</p>}
    {current?.plan?.venues?.kind==='choose-area'&&<section className="chat-venue-compare oasis-empty-state"><h2 tabIndex={-1}>Which area?</h2>
      <p>{current.plan.venues.message??'Choose the match before searching for venues.'}</p>
      {canResolve&&current.plan.venues.choices.length?current.plan.venues.choices.map(choice=><button className="quiet" key={choice.id} onClick={()=>onArea?.(choice.id)}>{choice.label}</button>):
        onSearch&&<button onClick={()=>onRefine?.()}>Enter a city and state or ZIP</button>}</section>}
    {current?.plan?.venues?.kind==='choose-time'&&<section className="chat-venue-compare oasis-empty-state"><h2 tabIndex={-1}>Choose a time</h2>
      <p>{current.plan.venues.message}</p>{current.plan.venues.availability&&<AvailabilityConflict items={current.plan.venues.availability} thread={thread} onPeople={onPeople} onChat={onChat}/>}{alternative&&onRefine&&<button onClick={()=>onRefine(undefined,alternative)}>Review {alternative.date} at {alternative.start}</button>}{onRefine&&<button onClick={()=>onRefine()} className={current.plan.venues.availability?.length?'quiet':'primary'}>Refine date and time</button>}
    </section>}
    {current&&comparison?.kind==='venues'&&<ChatVenueCards demo={demo} key={`${current.id}:${thread.me.id}`} comparison={comparison}
      thread={thread} client={client} requestId={current.id} active={active} newOptions={!!selected} onPeople={onPeople} onChat={onChat} onSearch={onRefine?()=>onRefine(comparison.query):undefined} onChoose={owner?id=>review(false,id):undefined}/>}
    {current?.plan&&!current.plan.venues&&<PlanCard thread={thread} summary={working?.requestId===current.id?working.summary:current.plan.summary} plan={current.plan}>
      {owner?(working?.requestId!==current.id&&<button className="primary" onClick={()=>review()}>{current.plan.proposal?'Review suggestion':'Review facts'}</button>):<p>Waiting for organizer review</p>}
    </PlanCard>}
    {(message||loadError)&&<p role="status">{message||loadError}</p>}
    {owner&&<>
    {working&&!current&&<p role="alert">The discussion or plan changed. These edits are kept locally, but the old proposal cannot be applied. Make a new plan.</p>}
    {working&&current&&working.requestId!==current.id&&<p role="status">A different proposal is available. Open it explicitly; your current edits were kept.</p>}
    {hasShared&&!working&&!current&&<button disabled={busy||!!working} onClick={()=>{setBusy(true);void client.call(`/threads/${thread.id}/review`,'POST',{contentVersion:thread.contentVersion,sharedVersion:thread.sharedVersion},life.current?.signal).then(async raw=>{const value=chatRequestResultSchema.parse(raw);if(!value.plan)return;setWorking({requestId:value.id,summary:value.plan.summary});setApproved(false);await onRefresh();}).catch(e=>setMessage(e instanceof Error?e.message:'Could not open shared corrections.')).finally(()=>setBusy(false));}}>Edit shared plan</button>}
    {working&&<section className="chat-approval"><h3 tabIndex={-1} ref={approvalHeading}>{chosen?`Review ${chosen.candidate.name}`:'Review before sharing'}</h3>
      {chosen&&<p>{chosen.visitor?.address??chosen.candidate.address} · {chosen.status==='fits'?'Meets the checked constraints':'Check price, hours, travel, and any remaining requirements before going.'}</p>}{timeFact&&<FactEditor key={timeFact.id} fact={timeFact} summary={working.summary} onApply={fact=>{
      setWorking({...working,summary:{...working.summary,facts:working.summary.facts.map(old=>old.id===fact.id?fact:old)}});
      setTimeId(null);setApproved(false);approvalHeading.current?.focus();
    }} onCancel={()=>setTimeId(null)}/>}<p className="note">Check the facts and sources below. Only shared details will be visible to members.</p><label className="check-label"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/>I reviewed this shared summary, its uncertainty and source quotes, and approve applying it to this outing.</label><p className="note">{chosen?'Confirming replaces this chat’s shared venue snapshot. Nothing is booked; published RSVP plans use their separate revision workflow.':'This does not book or change a confirmed plan. Published plans still use their existing revision workflow.'}</p><button className="primary" disabled={busy||!approved||!!timeFact||!current||current.plan?.proposal?.fit==='does-not-fit'||working.requestId!==current.id} onClick={()=>{
      if(document.querySelector('.chat-plan-editor .fact-form')){setMessage('Apply or cancel the open editor before sharing these facts.');return;}if(!current)return;
      const input={contentVersion:current.contentVersion,sharedVersion:current.sharedVersion,summary:savedSummarySchema.parse(working.summary),...(working.venueId?{venueId:working.venueId}:{}),approved:true};setBusy(true);void client.call(`/threads/${thread.id}/requests/${current.id}/apply`,'POST',input,life.current?.signal).then(async()=>{setWorking(null);setApproved(false);setMessage(working.venueId?'Shared plan confirmed. Nothing booked.':'Published plans and RSVPs are unchanged.');await onRefresh();
        requestAnimationFrame(()=>{
          const pane=document.querySelector<HTMLElement>('.chat-plan-pane');
          if(pane && !pane.hidden){pane.scrollTop=0;pane.querySelector('h2')?.focus({preventScroll:true});}
        });}).catch(e=>setMessage(e instanceof Error?e.message:'The shared update failed. Your edits were kept.')).finally(()=>setBusy(false));
    }}>{busy?'Applying…':chosen?'Confirm shared plan':current?.plan?.proposal?'Use this plan':'Apply shared facts'}</button>
    <button className="quiet" disabled={busy} onClick={()=>{if(window.confirm('Discard this local review and its edits?')){setWorking(null);setApproved(false);setMessage('');}}}>Cancel review</button></section>}
    {working&&<SummaryReview summary={summary} sourceKind="ai" onChange={next=>{if(!working){setMessage('Use a current proposal to prepare a shared correction, or edit the private session in the full workspace.');return;}setWorking({...working,summary:next});setApproved(false);}} proposal={{...(loaded&&client.token?{saved:{id:loaded.id,revision:loaded.revision},token:client.token}:{}),getEditRevision:()=>edits.current}}/>}
    </>}
    {!!choices?.suggestions.length&&<details className="chat-options"><summary>Activity ideas &amp; map searches</summary><Ideas plan={choices} thread={thread} demo={demo}/></details>}
    {shortlist.message&&<p role="status">{shortlist.message}</p>}
    {owner&&(hasShared||!!current||!!shortlist.content.options.length||(!demo&&!!loaded))&&<><details className="chat-voting"><summary>Shortlist ({shortlist.content.options.length}), voting &amp; RSVPs</summary><p className="note">Shortlist selections are temporary until you explicitly save them below. Preview exactly what friends will see before publishing.</p>{loaded?<OrganizerBallot loaded={loaded} token={client.token} content={shortlist.content} onContent={shortlist.onContent} changeRevision={shortlist.changeRevision} onMessage={shortlist.onMessage} demoRequest={demo?((path,method,body)=>client.call(`/demo-ballots${path}`,method,body)):undefined}/>:<p>Load the owned session before saving or publishing the shortlist.</p>}{loaded&&onOpenSession?<button className="quiet" onClick={()=>onOpenSession(loaded)}>Open full workspace for final plans and RSVPs →</button>:
      <a href={`/?session=${thread.sessionId}`}>Open full workspace for final plans and RSVPs →</a>}</details>
    </>}
  </div></PlanExperience>;
}
// Kept as a response-boundary check in callers; proposals never become saves by parsing.
export const verifiedChatProposal=(value:unknown)=>chatRequestResultSchema.parse(value);
