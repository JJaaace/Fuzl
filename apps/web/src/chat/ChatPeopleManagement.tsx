import { newRecordId } from '@fuzl/planning';
import {useEffect,useRef,useState} from 'react';
import type {ChatThread,SavedSession} from '@fuzl/planning';
import CrewInviteCard from './CrewInviteCard';
import {newEditPermission} from '../guests/api';
import type {ChatClient} from './client';
interface Invitation {id:string;expiresAt:string;allowAI:boolean;revoked:boolean;active:boolean}
export default function ChatPeopleManagement({thread,client,onRefresh,demo,invite}:{invite:React.RefObject<HTMLDetailsElement|null>;thread:ChatThread;client:ChatClient;onRefresh:()=>Promise<void>;demo:boolean}){
  const [expiry,setExpiry]=useState('');
  const [invitations,setInvitations]=useState<Invitation[]>([]),[allowAI,setAllowAI]=useState(false),[busy,setBusy]=useState(false),[url,setUrl]=useState(''),[error,setError]=useState(''),[reload,setReload]=useState(0);
  const attempt=useRef<{id:string;token:string;allowAI:boolean}|null>(null),lock=useRef(false),life=useRef<AbortController|null>(null);
  useEffect(()=>{const controller=new AbortController();life.current=controller;void client.call<Invitation[]>(`/threads/${thread.id}/invites`,'GET',undefined,controller.signal).then(invites=>{if(!controller.signal.aborted)setInvitations(invites);}).catch(()=>{if(!controller.signal.aborted)setError('Invitation or identity-mapping details could not load. Reconnect before changing access.');});return()=>controller.abort();},[client,thread.id,thread.sessionId,thread.sharedVersion,reload]);
  async function mutate(path:string,method:string,body?:unknown){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await client.call(path,method,body,life.current?.signal);await onRefresh();setReload(n=>n+1);}catch(e){setError(e instanceof Error?e.message:'The access change failed. Retry deliberately.');}finally{lock.current=false;setBusy(false);}}
  async function create(){if(lock.current)return;lock.current=true;setBusy(true);setError('');if(!attempt.current||attempt.current.allowAI!==allowAI)attempt.current={id:newRecordId(),token:newEditPermission().editToken,allowAI};const input={...attempt.current,days:7};try{const result=await client.call<Invitation>(`/threads/${thread.id}/invites`,'POST',input,life.current?.signal);setExpiry(result.expiresAt);setUrl(demo?'Simulated invitation — use the demo’s guest identity controls.':`${window.location.origin}/chat#invite=${input.token}`);attempt.current=null;setReload(n=>n+1);}catch(e){setError(e instanceof Error?e.message:'Invitation failed. Retry keeps the same invitation identity.');}finally{lock.current=false;setBusy(false);}}
  return <>    <details className="chat-invite crew-invite-card" ref={invite} open>
      <summary>Invite people</summary>
      <p>Anyone with this link can join and read earlier messages and shared plans. Private notes and imported chats stay private.</p>
      <details><summary>Invite options</summary>
        <label className="check-label"><input type="checkbox" checked={allowAI} disabled={busy} onChange={e=>setAllowAI(e.target.checked)}/>Allow members to make plans</label>
        <p>Applies to signed-in members joining through the next link. Gemini usage limits still apply.</p>
      </details>
      <button className="primary" disabled={busy} onClick={()=>void create()}>Create 7-day chat invitation</button>
      {url&&<><p className="note">Expires {new Date(expiry).toLocaleString()}</p><CrewInviteCard key={url} url={url} demo={demo} onError={setError}/></>}
      <p>Copy before reloading. Revoking a link ends access for everyone who joined through it.</p>
      {invitations.map((item,index)=><div key={item.id}>
        <span>Invitation {invitations.length-index} · expires {new Date(item.expiresAt).toLocaleString()} · {item.allowAI?'Planning enabled':'Chat only'}</span>
        {item.active&&<button disabled={busy} onClick={()=>{if(window.confirm('Revoke this invitation and all access granted through it?'))void mutate('/threads/'+thread.id+'/invites/'+item.id,'DELETE').then(()=>setUrl(''));}}>Revoke invitation &amp; joined access</button>}
      </div>)}
    </details>{error&&<p role="alert">{error}</p>}</>;
}

export function PlanningIdentities({thread,session,client,onRefresh}:{thread:ChatThread;session:SavedSession|null;client:ChatClient;onRefresh:()=>Promise<void>}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <details className="chat-mapping"><summary>Planning identities</summary><p>Organizer-only mapping. Matching names do not establish identity or grant access. Leave separate identities separate unless you know they are the same person.</p>{session?thread.members.filter(m=>m.active).map(member=><label className="field" key={member.id}>{member.name}<select aria-label={`Planning identity for ${member.name}`} disabled={busy} value={member.planningParticipantId??''} onChange={event=>{setBusy(true);setError('');void client.call(`/threads/${thread.id}/members/${member.id}`,'PUT',{planningParticipantId:event.target.value||null,contentVersion:thread.contentVersion}).then(onRefresh).catch(error=>setError(error instanceof Error?error.message:'Identity mapping failed.')).finally(()=>setBusy(false));}}><option value="">Separate conversation identity</option>{session.payload.summary.participants.map(p=><option key={p.id} value={p.id}>{p.name||'Unnamed person'}</option>)}</select></label>):<p>Saved identity details are unavailable until the organizer’s session loads.</p>}{error&&<p role="alert">{error}</p>}</details>;
}
