import { useEffect, useRef, useState } from 'react';
import { recordId } from '@fuzl/planning';
import { useAccount } from '../accounts/AccountProvider';
import { useChatProfile } from '../accounts/ChatProfileProvider';
import { requestGoogleInvitationSignIn } from '../accounts/google';
import { newEditPermission } from '../guests/api';
import Avatar from '../ui/Avatar';
import Logo from '../ui/Logo';
import { ChatFailure, makeChatClient, readChatCredential, writeChatCredential } from './client';
import InvitationScenery from './InvitationScenery';

interface Preview {
  title: string;
  threadId: string;
  allowAI: boolean;
  alreadyMember?: boolean;
}
type Problem = { text: string; reference?: string; terminal?: boolean };
function problem(error: unknown, fallback: string): Problem {
  if (!(error instanceof ChatFailure)) return { text: fallback };
  if (error.code === 'chat_access_revoked' || error.status === 404 || error.status === 410) {
    return {text:'This invitation expired or was revoked. Ask the organizer for a new link.',reference:error.reference,terminal:true};
  }
  return {text:error.message, reference:error.reference};
}

export default function ChatInvitation({token,onClose,onJoined}:{
  token:string|null;onClose:()=>void;onJoined:(threadId:string)=>void;
}) {
  const {session,client,appOrigin,loading,error:accountError,reload}=useAccount();
  const profile=useChatProfile();
  const authToken=session?.access_token;
  const [result,setResult]=useState<{identity: string | undefined; preview: Preview | null; failure?: Problem}>();
  const [issue,setIssue]=useState<Problem>();
  const [retry,setRetry]=useState(0);
  const [name,setName]=useState('');
  const [approved,setApproved]=useState(false);
  const [guest,setGuest]=useState(false);
  const [busy,setBusy]=useState<'google'|'join'|null>(null);
  const action=useRef<AbortController|null>(null);
  const attempt=useRef<ReturnType<typeof newEditPermission>|null>(null);
  const current=result?.identity===authToken?result:undefined;
  const preview=current?.preview;
  const savedName=profile?.name.trim().slice(0,60)??'';
  const displayName=guest?name.trim():savedName||name.trim();
  const showConsent=!!preview && (!!session||guest) && (!preview.alreadyMember || guest);
  useEffect(()=>{
    const controller=new AbortController();
    if(token && !loading) {
      void makeChatClient(authToken,undefined,token).call<Preview>('/invite','GET',undefined,controller.signal).then(value=>{
        if(controller.signal.aborted)return;
        if (!recordId.safeParse(value.threadId).success || typeof value.title!=='string' || !value.title.trim()) throw new Error();
        setResult({identity:authToken,preview:value});
      }).catch(error=>{
        if(!controller.signal.aborted)setResult({identity:authToken,preview:null,failure:problem(error,'Couldn’t check this invitation. Try again.')});
      });
    }
    return()=>controller.abort();
  },[token,authToken,loading,retry]);
  useEffect(()=>()=>action.current?.abort(),[]);
  async function google(){
    if(!token||!client||action.current)return;
    const controller=new AbortController();
    action.current=controller;setBusy('google');setIssue(undefined);
    const failure=await requestGoogleInvitationSignIn(client.auth,window.location.origin,appOrigin,token,{
      getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value),
    },url=>{if(!controller.signal.aborted) window.location.assign(url);});
    if(!controller.signal.aborted&&failure){
      setIssue({text:failure});setBusy(null);action.current=null;
    }
  }
  async function join(){
    if(!preview||!token||!approved||!displayName||(!authToken&&!guest)||action.current)return;
    const controller=new AbortController();
    action.current=controller;setBusy('join');setIssue(undefined);
    try{
      const prior=guest?readChatCredential(preview.threadId,{getItem:key=>sessionStorage.getItem(key)}):null;
      const {submissionId:joinId,editToken:credential}=prior?{submissionId:prior.joinId,editToken:prior.credential}:(attempt.current??=newEditPermission());
      if(guest){
        try {
          writeChatCredential({threadId:preview.threadId,memberId:prior?.memberId??'pending',joinId,credential});
          if(readChatCredential(preview.threadId)?.credential!==credential)throw new Error();
        } catch {setIssue({text:'This browser can’t keep the guest credential. Sign in or open the original invite in a regular browser tab.'});return;}
      }
      const joined=await makeChatClient(guest?undefined:authToken,undefined,token)
        .call<{threadId:string;memberId:string}>('/join','POST',{joinId,credential,displayName,acknowledgeHistory:true},controller.signal);
      if(controller.signal.aborted)return;
      if(joined.threadId!==preview.threadId || !recordId.safeParse(joined.memberId).success)throw new Error();
      if(guest)writeChatCredential({...joined,joinId,credential});
      onJoined(joined.threadId);
    }catch(error){
      if(!controller.signal.aborted)setIssue(problem(error,'Couldn’t join the chat. Your entries are ready for a retry.'));
    }finally{
      if(action.current===controller){action.current=null;if(!controller.signal.aborted)setBusy(null);}
    }
  }
  const failure=issue??current?.failure;
  const terminal=!!failure?.terminal;
  return <div className="invitation-page">
    <InvitationScenery/>
    <header className="invitation-header">
      <a className="brand" href="/" aria-label="Fuzl Home" onClick={onClose}><Logo size={36}/>Fuzl</a>
      <a href="/" onClick={onClose}>What is Fuzl?</a>
    </header>
    <main className="invitation-main">
      <section className="invitation-card" aria-labelledby="invitation-title">
        <div className="invitation-mascot"><Logo size={66}/></div>
        {preview||(!failure&&token)?<p className="eyebrow">You’re invited</p>:null}
        <h1 id="invitation-title">{preview?.title??(!token||failure?'Invitation unavailable':'Opening invitation…')}</h1>
        {preview&&<p className="invitation-subtitle">Make plans with your people.</p>}
        {!token&&<p role="alert">This link is incomplete. Ask the organizer to share it from People → Copy link.</p>}
        {token&&!preview&&!failure&&<p className="note" role="status">Checking the invitation…</p>}
        {preview&&!terminal&&(!session&&!guest?<button className="primary invitation-primary" disabled={loading||!client||!!busy} onClick={()=>void google()}>
          {busy==='google'?'Opening Google…':'Continue with Google'}
        </button>:null)}
        {preview&&!terminal&&session&&!guest&&<div className="invitation-identity">
          <Avatar id={session.user.id} name={savedName} client={profile?.client} path={profile?.saved?.avatar?'/profile/picture':undefined} version={profile?.saved?.avatar??undefined} image={profile?.googlePhoto}/>
          <span>Joining as <strong>{savedName||'your Google account'}</strong></span>
          <button className="quiet" disabled={!client||!!busy} onClick={()=>void google()}>Switch account</button>
        </div>}
        {preview?.alreadyMember&&!guest&&!terminal&&<button className="primary invitation-primary" onClick={()=>onJoined(preview.threadId)} disabled={!!busy}>Open chat <span aria-hidden="true">→</span></button>}
        {showConsent&&!terminal&&<form onSubmit={event=>{event.preventDefault();void join();}}>
          {(guest||!savedName)&&<label className="field">Your name<input required value={name} autoComplete="name" maxLength={60} disabled={!!busy} onChange={event=>setName(event.target.value)}/></label>}
          <label className="invitation-consent"><input type="checkbox" checked={approved} disabled={!!busy} onChange={event=>setApproved(event.target.checked)}/>
            <span>I understand earlier messages are visible to members and my messages will be shared.</span>
          </label>
          <button className="primary invitation-primary" disabled={!approved||!displayName||!!busy} aria-busy={busy==='join'}>
            {busy==='join'?'Joining…':'Join chat'} <span aria-hidden="true">→</span>
          </button>
          {!approved&&<p className="note">Acknowledge the shared history to join.</p>}
        </form>}
        {preview&&!terminal&&<details className="invitation-disclosure">
          <summary><span>AI planning can share chat with Google Gemini. <u>How this works</u></span></summary>
          <p>Members can see previous messages and shared plans. Private session notes, imports and private budgets stay out of the chat.</p>
          <p>{preview.allowAI?'Signed-in members can explicitly request planning.':'The organizer controls AI planning.'} When requested, recent eligible messages go to Gemini. Google may use unpaid-service content for improvement and human review.</p>
        </details>}
        {preview&&!terminal&&!session&&!preview.alreadyMember&&<button className="quiet invitation-alternative" disabled={!!busy} onClick={()=>{setGuest(!guest);setApproved(false);setIssue(undefined);}}>
          {guest?'Use an account instead':'Join without an account'}
        </button>}
        {failure&&<p role="alert" className="invitation-error">{failure.text}{failure.reference&&<small>Error reference {failure.reference}</small>}</p>}
        {current?.failure&&!terminal&&<button disabled={!!busy} onClick={()=>{setResult(undefined);setIssue(undefined);setRetry(value=>value+1);}}>Check invitation again</button>}
        {accountError&&!guest&&<p role="status" className="note">{accountError} <button disabled={loading||!!busy} onClick={reload}>Reload sign-in</button></p>}
        <a className="invitation-back" href="/" onClick={onClose}>Back to home</a>
      </section>
    </main>
  </div>;
}
