import {useState} from 'react';
import type {ReactNode,RefObject} from 'react';
import type {ChatThread,SavedSession} from '@fuzl/planning';
import type {ChatClient} from './client';
import CrewScene from './CrewScene';
import CrewMemberDetails from './CrewMemberDetails';
import CrewSettingsDrawer from './CrewSettingsDrawer';
import ChatPeopleManagement,{PlanningIdentities} from './ChatPeopleManagement';
import ChatGroupDetails from './ChatGroupDetails';
export default function CrewPeople({thread,client,active,invite,onRefresh,onRemove,demo,saved,error,settings,settingsOpen,onSettings,onInvite}:{thread:ChatThread;client:ChatClient;active:boolean;invite:RefObject<HTMLDetailsElement|null>;onRefresh:()=>Promise<void>;onRemove:(id:string)=>void;demo:boolean;saved:SavedSession|null;error:string;settings:ReactNode;settingsOpen:boolean;onSettings:(open:boolean)=>void;onInvite:()=>void}){
 const [selected,setSelected]=useState(thread.me.id),[notice,setNotice]=useState('');
 const member=thread.members.find(m=>m.id===selected)??thread.me,organizer=thread.me.role==='organizer';
 function inviteCrew(){if(organizer)onInvite();else{setNotice('Ask the organizer to create a private invitation. Only the organizer can change chat access.');requestAnimationFrame(()=>document.querySelector<HTMLElement>('.crew-invite-notice')?.focus());}}
 return <div className="crew-workspace">
  <div className="crew-toolbar"><span>{thread.members.length} {thread.members.length===1?'person':'people'} · {thread.members.filter(m=>m.active).length} with chat access</span><button className="quiet" onClick={event=>{event.currentTarget.focus();onSettings(true);}}>Group settings</button></div>
  <div className="crew-layout"><CrewScene thread={thread} client={client} selected={member.id} active={active&&!settingsOpen} onInvite={inviteCrew} onSelect={next=>{if(document.querySelector('.crew-inline-editor')&&!window.confirm('Leave the unapplied detail edit?'))return;setSelected(next.id);setNotice('');}}/>
   <div className="crew-side"><CrewMemberDetails key={member.id} thread={thread} member={member} client={client} onRefresh={onRefresh} onRemove={onRemove} onInvite={inviteCrew}/>
    {organizer?<ChatPeopleManagement thread={thread} client={client} invite={invite} onRefresh={onRefresh} demo={demo}/>:<p className="crew-invite-notice" role="status" tabIndex={-1}>{notice||'Your organizer manages invitations. Choose a person to see their shared planning details.'}</p>}
    <div className="crew-quiet-actions"><button className="quiet" onClick={event=>{event.currentTarget.focus();onSettings(true);}}>Saved group</button>{thread.me.role!=='organizer'&&<button className="quiet" onClick={()=>onRemove(thread.me.id)}>Leave conversation</button>}</div>
   </div>
  </div>
  <CrewSettingsDrawer open={settingsOpen&&active} onClose={()=>onSettings(false)}>
    <ChatGroupDetails thread={thread} saved={saved} error={error}/>
    {organizer&&<PlanningIdentities thread={thread} session={saved} client={client} onRefresh={onRefresh}/>}
    {settings}
    <section className="crew-leave"><h3>Leave group</h3>{organizer?<p>You organize this conversation. The existing saved-group controls manage deletion; leaving does not transfer ownership.</p>:<button onClick={()=>onRemove(thread.me.id)}>Leave conversation</button>}</section>
  </CrewSettingsDrawer>
 </div>;
}
