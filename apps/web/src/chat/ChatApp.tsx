import AccountSignIn from '../accounts/AccountSignIn';
import SavedGroups from '../accounts/SavedGroups';
import ChatAccount from './ChatAccount';
import {emptyChatDraft} from './ChatComposer';
import type {ChatDraftMedia} from './ChatComposer';
import ChatRail from './ChatRail';
import {useDesktopRail,useLayoutPreference} from './layout';
import {PrimaryNavigation} from '../ui/SiteNavigation';
import { newRecordId } from '@fuzl/planning';
import { useCallback,useEffect,useRef,useState } from 'react';
import type { SavedGroup,ChatThread,SavedSession,SessionListItem } from '@fuzl/planning';
import { chatThreadSchema } from '@fuzl/planning';
import type { ChatClient,ThreadItem } from './client';
import type { OutboxMessage } from './messageState';
import ChatRoom from './ChatRoom';
import ChatWelcome from './ChatWelcome';
import { useChatProfile } from '../accounts/ChatProfileProvider';
import Icon from '../ui/Icon';
import Logo from '../ui/Logo';
import DotField from '../ui/DotField';
export default function ChatApp({client,initialId='',initialGroup='',initialSession='',joinedThread,demo=false,signOut,onOpenSession}:{signOut?:()=>void;onOpenSession?:(saved:SavedSession,focusOuting?:boolean)=>void;client:ChatClient;initialId?:string;initialGroup?:string;initialSession?:string;joinedThread?:{id:string};demo?:boolean}){
  const profile = useChatProfile();
  const [listOpen,setListOpen]=useState(!initialId&&!initialGroup);
  const [sidebarOpen,toggleSidebar]=useLayoutPreference('conversations');
  const sidebarDesktop=useDesktopRail(851);
  const shell=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const viewport=window.visualViewport;
    if(!viewport)return;
    function resize(){
      if(viewport?.scale===1)shell.current?.style.setProperty('--chat-height',viewport.height+'px');
    }
    resize();
    viewport.addEventListener('resize',resize);
    return ()=>viewport.removeEventListener('resize',resize);
  },[]);
  const [threads,setThreads]=useState<ThreadItem[]>([]),[groups,setGroups]=useState<SavedGroup[]>([]),[selected,setSelected]=useState(initialId),[creating,setCreating]=useState(!!initialGroup&&!initialId),[title,setTitle]=useState(''),[displayName,setDisplayName]=useState(''),[groupId,setGroupId]=useState(initialGroup),[sessionId,setSessionId]=useState(initialSession),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0);
  const [openedInvite,setOpenedInvite]=useState(joinedThread);
  if(joinedThread&&joinedThread!==openedInvite){
    setOpenedInvite(joinedThread);setSelected(joinedThread.id);setListOpen(false);setCreating(false);
  }
  const manageDialog=useRef<HTMLDialogElement>(null);
  const [managing,setManaging]=useState(false);
  const [savedSessions,setSavedSessions]=useState<SessionListItem[]>([]);
  const [sessionError,setSessionError]=useState('');
  useEffect(()=>{
    if(!groupId||!creating||!client.sessions)return;
    const controller=new AbortController();
    void client.sessions(groupId,controller.signal).then(rows=>{
      if(!controller.signal.aborted){setSavedSessions(rows);setSessionError('');}
    }).catch(()=>{if(!controller.signal.aborted)setSessionError('Saved sessions could not be loaded. You can still start a new outing.');});
    return ()=>controller.abort();
  },[client,creating,groupId]);
  const [listReady,setListReady]=useState(false);
  const [media,setMedia]=useState<Record<string,ChatDraftMedia>>({});
  const [drafts,setDrafts]=useState<Record<string,string>>({}),[outboxes,setOutboxes]=useState<Record<string,OutboxMessage[]>>({});
  const [destination,setDestination]=useState(''),[timeZone,setTimeZone]=useState('');
  const creation=useRef<{key:string;id:string}|null>(null),lock=useRef(false),life=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();life.current=c;void Promise.all([(client.token||demo?client.call<ThreadItem[]>('/threads','GET',undefined,c.signal):Promise.resolve([])),client.groups(c.signal)]).then(([list,owned])=>{if(c.signal.aborted)return;setListReady(true);setError('');setThreads(client.token||demo||list.length?list:initialId?[{id:initialId,title:'Joined outing',groupId:initialGroup,groupName:'Joined conversations',sessionId:initialSession}]:[]);setGroups(owned);setGroupId(current=>owned.some(group=>group.id===current)?current:'');}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Could not load conversations.');});return()=>c.abort();},[client,reload,initialGroup,initialId,initialSession,demo]);
  useEffect(()=>{
    if(!client.token)return;
    const controller=new AbortController();
    const timer=window.setInterval(()=>{
      if(document.hidden||!shell.current?.getClientRects().length)return;
      void client.call<ThreadItem[]>('/threads','GET',undefined,controller.signal).then(items=>{
        if(!controller.signal.aborted)setThreads(items);
      }).catch(()=>{ /* Keep the last good list. The active thread reports connection state. */ });
    },20000);
    return()=>{controller.abort();window.clearInterval(timer);};
  },[client]);
  useEffect(()=>{const guard=(event:BeforeUnloadEvent)=>{if(Object.values(media).some(v=>v.images.length)||Object.values(drafts).some(v=>v.trim())||Object.values(outboxes).some(v=>v.length)){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[drafts,outboxes,media]);
  const updateOutbox=useCallback((update:(old:OutboxMessage[])=>OutboxMessage[])=>setOutboxes(old=>({...old,[selected]:update(old[selected]??[])})),[selected]);
  function canLeave(){return !document.querySelector('.chat-approval,.chat-plan-editor .fact-form')||window.confirm('Leave the unapplied Plan edits? Your saved thread and messages will stay.');}
  function open(id:string){if(id!==selected&&!canLeave())return;setSelected(id);setListOpen(false);setCreating(false);if(!demo)window.history.replaceState(null,'',`/chat?thread=${id}`);}
  function create(group='',session=''){
    const existing=session&&threads.find(thread=>thread.sessionId===session);
    if(existing){open(existing.id);manageDialog.current?.close();return;}
    if(!canLeave())return;
    if (!groups.length && client.token) { manageGroups(); return; }
    setGroupId(group);
    setDisplayName(current => current || profile?.name || '');
    setSessionId(session);
    setSavedSessions([]);
    setSessionError('');
    setCreating(true);
    setListOpen(false);
    manageDialog.current?.close();
  }
  function manageGroups(){setManaging(true);manageDialog.current?.showModal();}
  const existingChat=sessionId?threads.find(thread=>thread.sessionId===sessionId):undefined;
  const onGroupsChanged=()=>setReload(n=>n+1);
  return <div ref={shell} className={'chat-shell'+(listOpen?' show-list':'')+(demo?' demo-shell':'')+(!selected&&!creating?' is-chat-home':'')} onClickCapture={event=>{
    const anchor=(event.target as Element).closest('a');
    if(anchor&&anchor.getAttribute('href')?.startsWith('/')&&!canLeave())event.preventDefault();
  }}>
    <DotField active dimmed/>
    <header className="chat-app-header">
      <a className="brand" href="/" aria-label="Fuzl Home"><Logo size={32}/><span>Fuzl</span></a>
      <PrimaryNavigation current="conversations"/>
      {signOut?<ChatAccount logout={signOut} onSave={()=>setReload(n=>n+1)}/>:!demo&&<AccountSignIn/>}
    </header>
    <div className="chat-layout">
      <ChatRail id="chat-sidebar" side="left" open={!sidebarDesktop||!selected||creating||sidebarOpen}
      toggle={sidebarDesktop&&selected&&!creating?toggleSidebar:undefined} label="Conversations">
      <div className="chat-sidebar">
        <div className="chat-list-heading"><h2>Conversations</h2></div>
        {groups.length>0&&<button className="new-chat" onClick={()=>create()}><Icon name="plus"/>New chat</button>}
        {threads.map(t=><button key={t.id} aria-pressed={selected===t.id&&!creating} className="chat-choice" onClick={()=>open(t.id)}>
          <Icon name="chat"/><span>{t.title}<small className="chat-choice-preview" title={t.groupName}>{t.preview??t.groupName}</small></span>
        </button>)}
        {!listReady&&!error&&<p role="status">Loading chats…</p>}

        <div className="chat-links">
          {error&&<button type="button" className="quiet" onClick={()=>{setError('');setReload(n=>n+1);}}>Retry loading chats</button>}
          {client.token&&<button type="button" className="quiet" onClick={manageGroups}>Manage groups</button>}
        </div>
        {error&&listOpen&&<p role="alert">{error}</p>}
      </div>
      </ChatRail>
      {client.token&&onOpenSession&&<dialog ref={manageDialog} className="manage-groups-dialog" aria-label="Manage groups" onClose={()=>setManaging(false)}>
        <header><h2>Manage groups</h2><button type="button" className="quiet" onClick={()=>manageDialog.current?.close()}>Close</button></header>
        <SavedGroups token={client.token} active={managing} onChange={onGroupsChanged} onConversation={create}
          onOpen={(saved,focusOuting)=>{manageDialog.current?.close();onOpenSession(saved,focusOuting);}}/>
      </dialog>}
    <main className="chat-main">{creating?<section className="chat-create"><h1>New chat</h1><p>Messages are saved. The chat starts with a blank plan. Private session details stay private.</p><form onSubmit={event=>{event.preventDefault();if(existingChat||lock.current||!title.trim()||!displayName.trim()||!groupId)return;lock.current=true;setBusy(true);setError('');const key=JSON.stringify([groupId,sessionId,title,displayName,destination,timeZone]);if(creation.current?.key!==key)creation.current={key,id:newRecordId()};void client.call<ChatThread>('/threads','POST',{creationId:creation.current.id,groupId,title:title.trim(),displayName:displayName.trim(),...(destination.trim()&&timeZone?{destination:{label:destination.trim(),timeZone}}:{}),...(sessionId?{sessionId}:{})},life.current?.signal).then(value=>{const thread=chatThreadSchema.parse(value);open(thread.id);setThreads(old=>[{id:thread.id,title:thread.title,groupId:thread.groupId,groupName:thread.groupName,sessionId:thread.sessionId},...old.filter(t=>t.id!==thread.id)]);setTitle('');creation.current=null;}).catch(e=>setError(e instanceof Error?e.message:'Thread creation failed. Retry with the same fields.')).finally(()=>{lock.current=false;setBusy(false);});}}>
      <label className="field">Start from a saved group<select value={groupId} onChange={e=>{setGroupId(e.target.value);setSessionId('');setSavedSessions([]);setSessionError('');}} required><option value="">Choose a group</option>{groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
      {!!groupId&&savedSessions.length>0&&<label className="field">Saved planning session<select value={sessionId} onChange={event=>setSessionId(event.target.value)}>
        <option value="">Start a new outing</option>
        {savedSessions.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>}
      {sessionError&&<p role="status">{sessionError}</p>}
      {existingChat&&<button type="button" onClick={()=>open(existingChat.id)}>Open existing chat</button>}
      <label className="field">Outing name<input required maxLength={100} value={title} placeholder="Friday night" onChange={e=>setTitle(e.target.value)}/></label><label className="field">Outing destination<input maxLength={100} value={destination} onChange={e=>setDestination(e.target.value)} placeholder="City, state (optional)"/></label>{destination.trim()&&<label className="field">Outing time zone<select value={timeZone} required onChange={e=>setTimeZone(e.target.value)}><option value="">Choose the destination time zone</option><option>America/Chicago</option><option>America/New_York</option><option>America/Denver</option><option>America/Los_Angeles</option></select></label>}<label className="field">Your conversation name<input required maxLength={60} value={displayName} placeholder="Alex" onChange={e=>setDisplayName(e.target.value)}/></label>{sessionId&&<p className="note">Connected to the selected saved session. Its private facts and sources will not be copied into chat.</p>}<button className="primary" disabled={busy||!title.trim()||!displayName.trim()||!groupId||!!existingChat}>{busy?'Creating…':'Create chat'}</button><button type="button" className="quiet" onClick={()=>{setCreating(false);setListOpen(!selected);}}>Cancel</button></form></section>:selected?<ChatRoom showList={()=>setListOpen(true)} key={selected} id={selected} client={client} demo={demo} draft={drafts[selected]??''} media={media[selected]??emptyChatDraft} onMedia={value=>setMedia(old=>({...old,[selected]:value}))} onDraft={text=>setDrafts(old=>({...old,[selected]:text}))} outbox={outboxes[selected]??[]} onOutbox={updateOutbox} onRenamed={onGroupsChanged} onOpenSession={onOpenSession} onGroupConversation={create}/>:error ? <section className="chat-access"><h1>Couldn’t load chats</h1><p role="alert">{error}</p><button onClick={()=>{setError('');setReload(n=>n+1);}}>Try again</button></section>
      :!listReady ? <p className="chat-access" role="status">Loading chats…</p>
      :<ChatWelcome recent={threads[0]} onOpen={open} onCreate={groups.length || client.token && onOpenSession ? () => create() : undefined}/>}</main></div>
  </div>;
}
