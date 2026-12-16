import type {SavedSession} from '@fuzl/planning';
import Logo from '../ui/Logo';
import {PrimaryNavigation} from '../ui/SiteNavigation';
import { useEffect,useMemo,useRef,useState } from 'react';
import { useAccount } from '../accounts/AccountProvider';
import SignIn from '../accounts/SignIn';
import { newEditPermission } from '../guests/api';
import { makeChatClient,readChatCredential,writeChatCredential } from './client';
import ChatApp from './ChatApp';
interface Invitation {id:string;threadId:string;title:string;groupName:string;allowAI:boolean;expiresAt:string;history:string}
const identifier=(value:string|null)=>value&&/^[\da-f]{8}-[\da-f-]{27}$/i.test(value)?value:'';
export default function ChatEntry({inviteToken,onOpenSession}:{inviteToken:string|null;onOpenSession:(saved:SavedSession,focusOuting?:boolean)=>void}){
  const {session,logout,loading}=useAccount(),[preview,setPreview]=useState<Invitation|null>(null),[error,setError]=useState(''),[displayName,setDisplayName]=useState(''),[approve,setApprove]=useState(false),[guest,setGuest]=useState(false),[busy,setBusy]=useState(false),[joined,setJoined]=useState('');
  const params=new URLSearchParams(window.location.search),threadId=joined||identifier(params.get('thread')),groupId=identifier(params.get('group')),sessionId=identifier(params.get('session'));
  const permission=threadId?readChatCredential(threadId):null;
  const guestCredential=permission?.credential;
  const client=useMemo(()=>makeChatClient(guestCredential?undefined:session?.access_token,guestCredential),[session?.access_token,guestCredential]);
  const actorKey=permission?.memberId??session?.user.id??'signed-out';
  const joining=useRef(false),attempt=useRef(newEditPermission()),life=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();life.current=c;if(inviteToken&&!joined)void makeChatClient(undefined,undefined,inviteToken).call<Invitation>('/invite','GET',undefined,c.signal).then(value=>{if(!c.signal.aborted)setPreview(value);}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Invitation unavailable.');});return()=>c.abort();},[inviteToken,joined]);
  const entryHeader=<header className="app-header chat-entry-header"><a href="/" className="brand" aria-label="Fuzl Home"><Logo/>Fuzl</a><PrimaryNavigation current="conversations"/>{!session&&<a className="nav-button" href="#chat-sign-in">Account</a>}</header>;
  if(inviteToken&&!joined)return <>{entryHeader}<main className="chat-join"><a href="/">← Fuzl workspace</a><p className="eyebrow">An outing invitation</p><h1>{preview?`Join ${preview.title}`:'Checking this invitation…'}</h1>{preview&&<>{!session&&<div id="chat-sign-in"><SignIn/></div>}<p>{preview.groupName}</p><p>{preview.history}</p><p>{preview.allowAI?'Signed-in members may explicitly request Gemini planning within the beta limits.':'The organizer controls Gemini planning. Members can send messages and ask recorded-fact questions.'}</p><p>AI planning sends eligible shared messages to Google Gemini; unpaid-service content may be used for improvement and human review. Keep sensitive information out of this thread. Display names are labels. Your account or dedicated browser credential controls access. Leaving, removal, expiration or invitation revocation ends access.</p><form onSubmit={event=>{event.preventDefault();if(joining.current||!preview||!displayName.trim()||!approve)return;joining.current=true;setBusy(true);setError('');const identity=session&&!guest?session.access_token:undefined,credential=attempt.current.editToken,joinId=attempt.current.submissionId;
      if(!identity){try{writeChatCredential({threadId:preview.threadId,memberId:'pending',joinId,credential});}catch{setError('This browser cannot keep the dedicated chat credential. Use a normal browser window or sign in before joining.');joining.current=false;setBusy(false);return;}}
      void makeChatClient(identity,undefined,inviteToken).call<{threadId:string;memberId:string}>('/join','POST',{joinId,credential,displayName:displayName.trim(),acknowledgeHistory:true},life.current?.signal).then(value=>{if(!identity)writeChatCredential({...value,joinId,credential});setJoined(value.threadId);window.history.replaceState(null,'',`/chat?thread=${value.threadId}`);sessionStorage.removeItem('fuzl-chat-invite');}).catch(e=>setError(e instanceof Error?e.message:'Could not join. Your permission is retained for a safe retry.')).finally(()=>{joining.current=false;setBusy(false);});}}><label className="field">Conversation name<input required maxLength={60} value={displayName} onChange={e=>setDisplayName(e.target.value)}/></label>{session&&<label className="check-label"><input type="checkbox" checked={guest} onChange={e=>setGuest(e.target.checked)}/>Join with a separate account-free browser credential instead of my signed-in account</label>}<label className="check-label"><input type="checkbox" checked={approve} onChange={e=>setApprove(e.target.checked)}/>I understand which history I can see and that my messages will be shared and saved.</label><button className="primary" disabled={busy||!approve||!displayName.trim()}>{busy?'Joining…':session&&!guest?'Join with my account':'Join conversation without an account'}</button></form></>}{error&&<p role="alert">{error}</p>}</main></>;
  if(loading&&!permission)return <>{entryHeader}<main className="chat-join"><p role="status">Checking your account…</p></main></>;
  if(!session&&!permission)return <>{entryHeader}<main id="chat-sign-in"><SignIn/><p>Have an invitation? Open its original chat link.</p></main></>;
  return <ChatApp key={actorKey} client={client} onOpenSession={onOpenSession} initialId={threadId} initialGroup={groupId} initialSession={sessionId} signOut={session?()=>{
    if(window.confirm('Sign out and clear this account’s conversation view and browser chat credentials? Unsent drafts and unapplied edits will be lost.'))void logout();
  }:undefined}/>;
}
