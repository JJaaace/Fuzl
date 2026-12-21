import {useEffect,useRef,useState} from 'react';
import type {CSSProperties} from 'react';
import {blankFact,newRecordId} from '@fuzl/planning';
import type {ChatMember,ChatThread,PlanningFact} from '@fuzl/planning';
import type {ChatClient} from './client';
import {Actions,ChatAvatar} from './ChatDetails';
import {avatarPath} from './MentionOptions';
import FactEditor from '../planning/FactEditor';
import {kindLabels} from '../planning/model';
import {crewFactLabel,crewFactStatus,crewStatus,memberFacts,personAccent} from './crew-presentation';
import {crewBurst} from './crew-motion';
export default function CrewMemberDetails({thread,member,client,onRefresh,onRemove,onInvite}:{thread:ChatThread;member:ChatMember;client:ChatClient;onRefresh:()=>Promise<void>;onRemove:(id:string)=>void;onInvite:()=>void}){
 const own=member.id===thread.me.id,facts=memberFacts(thread,member),status=crewStatus(thread,member);
 const [editing,setEditing]=useState<PlanningFact|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[changed,setChanged]=useState('');
 const root=useRef<HTMLElement>(null),life=useRef<AbortController|null>(null),attempt=useRef<{submissionId:string;contentVersion:number;fact:PlanningFact}|null>(null),burst=useRef<()=>void>(()=>{}),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 useEffect(()=>{const controller=new AbortController();life.current=controller;return()=>{controller.abort();burst.current();clearTimeout(timer.current);};},[member.id,thread.id]);
 async function save(fact:PlanningFact){if(busy||!own)return;setBusy(true);setMessage('');
  const previous=attempt.current,input=previous&&JSON.stringify(previous.fact)===JSON.stringify(fact)?previous:{submissionId:newRecordId(),contentVersion:thread.contentVersion,fact};attempt.current=input;
  try{const saved=await client.call<{factId?:string}>(`/threads/${thread.id}/me/facts`,'PUT',input,life.current?.signal);if(life.current?.signal.aborted)return;await onRefresh();setEditing(null);setChanged(saved.factId??fact.id);setMessage('Saved to the chat’s shared planning details. The confirmed outing is unchanged.');attempt.current=null;
   requestAnimationFrame(()=>{const chip=root.current?.querySelector<HTMLButtonElement>(`[data-fact-id="${CSS.escape(saved.factId??fact.id)}"]`);chip?.focus();if(chip){burst.current();burst.current=crewBurst(chip,personAccent(member.id),5);}});clearTimeout(timer.current);timer.current=setTimeout(()=>setChanged(''),1500);
  }catch(error){if(!life.current?.signal.aborted)setMessage(error instanceof Error?error.message:'Could not save. Your edit is kept; refresh the conversation before retrying.');}
  finally{if(!life.current?.signal.aborted)setBusy(false);}
 }
 return <section className="crew-detail" ref={root} style={{'--person-accent':personAccent(member.id)} as CSSProperties} aria-label={'Details for '+member.name}>
  <header><ChatAvatar name={member.name} id={member.id} client={client} path={avatarPath(thread.id,member)}/><div><h3>{member.name}{own?' · You':''}</h3><p>{member.role==='organizer'?'Organizer':'Member'} · {member.identity==='guest'?'Browser guest':'Signed-in account'}</p></div>
  {!member.active?<span className="crew-detail-access">Access ended</span>:(thread.me.role==='organizer'&&member.role!=='organizer'||thread.me.role!=='organizer'&&own)&&<Actions label={'Actions for '+member.name}><button onClick={()=>onRemove(member.id)}>{thread.me.role==='organizer'?'Remove participant':'Leave conversation'}</button></Actions>}</header>
  <p className="crew-selected-announcement" aria-live="polite" aria-atomic="true">{own?`Hey ${member.name}, here’s what Fuzl knows about you.`:`Here’s what ${member.name} shared.`}</p>
  <p className="crew-member-status">{!member.active?'Access ended':member.role==='organizer'?'Planning this one':status.label}</p>
  <div className="crew-fact-chips">{facts.map((fact,index)=>own?<button type="button" key={fact.id} data-fact-id={fact.id} data-changed={changed===fact.id} style={{'--chip-index':index} as CSSProperties} disabled={busy||!member.active} aria-label={'Edit your '+kindLabels[fact.kind].toLowerCase()} onClick={()=>{setEditing(fact);setMessage('');}}><small>{kindLabels[fact.kind]}</small>{crewFactLabel(fact,thread.sharedSummary)}<em>{crewFactStatus(fact)}</em></button>:<span className="crew-readonly-chip" key={fact.id} style={{'--chip-index':index} as CSSProperties}><small>{kindLabels[fact.kind]}</small>{crewFactLabel(fact,thread.sharedSummary)}<em>{crewFactStatus(fact)}</em></span>)}</div>
  {!facts.length&&<p className="note">No shared availability, budget, preferences or travel limit recorded yet.</p>}
  <p className="crew-lock-hint">{own?'Your edits are shared with this chat and recorded as your own statement. Private starting locations stay private.':'🔒 Shared details only. Only this person can use these inline editors.'}</p>
  {own&&member.active&&<details className="crew-add-detail"><summary>Add a planning detail</summary><div>{(['schedule','budget','travel','preference'] as const).map(kind=><button type="button" disabled={busy} key={kind} onClick={()=>{setEditing({...blankFact(kind,'crew-'+newRecordId()),subject:{kind:'participant',participantId:member.planningParticipantId??member.id}});setMessage('');}}>{kindLabels[kind]}</button>)}</div></details>}
  {editing&&own&&<div className="crew-inline-editor" aria-busy={busy}><fieldset disabled={busy}><FactEditor key={editing.id} fact={editing} summary={thread.sharedSummary} lockAttribution onApply={fact=>void save(fact)} onCancel={()=>{if(!busy){setEditing(null);attempt.current=null;}}}/></fieldset></div>}
  {message&&<p role="status" className="crew-edit-feedback">{message}</p>}
  {!!facts.some(f=>f.sourceIds.length)&&<details className="crew-source-quotes"><summary>Supporting shared quotes</summary>{thread.sharedSummary.sources.filter(source=>facts.some(f=>f.sourceIds.includes(source.id))).map(source=><blockquote key={source.id}>{source.text}</blockquote>)}</details>}
  {!member.active&&thread.me.role==='organizer'&&<><button className="crew-reinvite" onClick={onInvite}>Re-invite</button><p className="note">Review invitation controls. Creating a link does not restore an identity whose access was removed.</p></>}
 </section>;
}
