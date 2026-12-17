import type {SavedSession} from '@fuzl/planning';
import Logo from '../ui/Logo';
import {PrimaryNavigation} from '../ui/SiteNavigation';
import { useMemo, useState } from 'react';
import { useAccount } from '../accounts/AccountProvider';
import SignIn from '../accounts/SignIn';
import { makeChatClient,readChatCredential } from './client';
import ChatApp from './ChatApp';
import ChatInvitation from './ChatInvitation';
const identifier=(value:string|null)=>value&&/^[\da-f]{8}-[\da-f-]{27}$/i.test(value)?value:'';
export default function ChatEntry({inviteToken,invalidInvite,onInvitationDone,onOpenSession}:{
  inviteToken:string|null;invalidInvite:boolean;onInvitationDone:()=>void;
  onOpenSession:(saved:SavedSession,focusOuting?:boolean)=>void;
}){
  const {session,logout,loading}=useAccount();
  const params=new URLSearchParams(window.location.search),threadId=identifier(params.get('thread')),groupId=identifier(params.get('group')),sessionId=identifier(params.get('session'));
  const permission=threadId?readChatCredential(threadId,{getItem:key=>sessionStorage.getItem(key)}):null;
  const guestCredential=permission?.memberId==='pending'?undefined:permission?.credential;
  const client=useMemo(()=>makeChatClient(guestCredential?undefined:session?.access_token,guestCredential),[session?.access_token,guestCredential]);
  const actorKey=guestCredential?permission?.memberId:session?.user.id??'signed-out';
  const entryHeader=<header className="app-header chat-entry-header"><a href="/" className="brand" aria-label="Fuzl Home"><Logo/>Fuzl</a><PrimaryNavigation current="conversations"/>{!session&&<a className="nav-button" href="#chat-sign-in">Account</a>}</header>;
  const inviting=!!inviteToken || invalidInvite;
  const [mounted,setMounted]=useState(!inviting);
  const [joined,setJoined]=useState<{id:string}>();
  if(!inviting&&!mounted)setMounted(true);
  const invitation=inviting&&<ChatInvitation key={inviteToken??'invalid'} token={inviteToken} onClose={onInvitationDone} onJoined={id=>{
    window.history.replaceState(null,'',`/chat?thread=${id}`);
    setJoined({id});
    onInvitationDone();
  }}/>;
  if(loading&&!guestCredential)return invitation||<>{entryHeader}<main className="chat-join"><p role="status">Checking your account…</p></main></>;
  if(!session&&!guestCredential)return invitation||<>{entryHeader}<main id="chat-sign-in"><SignIn/><p>Have an invitation? Open the original link shared by the organizer.</p></main></>;
  return <>{invitation}{mounted&&<div hidden={inviting}>{joined&&<span role="status" className="sr-only">Conversation opened.</span>}<ChatApp key={actorKey} client={client} onOpenSession={onOpenSession} joinedThread={joined} initialId={threadId} initialGroup={groupId} initialSession={sessionId} signOut={session?()=>{
    if(window.confirm('Sign out and clear this account’s conversation view and browser chat credentials? Unsent drafts and unapplied edits will be lost.'))void logout();
  }:undefined}/></div>}</>;
}
