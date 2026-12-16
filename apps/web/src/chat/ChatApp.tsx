import ChatAccount from './ChatAccount';
import {emptyChatDraft} from './ChatComposer';
import type {ChatDraftMedia} from './ChatComposer';
import {useLayoutPreference} from './layout';
import {PrimaryNavigation} from '../ui/SiteNavigation';
import { newRecordId } from '@fuzl/planning';
import { useCallback,useEffect,useRef,useState } from 'react';
import type { SavedGroup,ChatThread } from '@fuzl/planning';
import { chatThreadSchema } from '@fuzl/planning';
import type { ChatClient,ThreadItem } from './client';
import type { OutboxMessage } from './messageState';
import ChatRoom from './ChatRoom';
import Icon from '../ui/Icon';
import Logo from '../ui/Logo';
import DotField from '../ui/DotField';
export default function ChatApp({client,initialId='',initialGroup='',initialSession='',demo=false,signOut}:{signOut?:()=>void;client:ChatClient;initialId?:string;initialGroup?:string;initialSession?:string;demo?:boolean}){
  const [listOpen,setListOpen]=useState(!initialId);
  const [sidebarOpen,toggleSidebar]=useLayoutPreference('conversations');
  const sidebarToggle=useRef<HTMLButtonElement>(null);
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
  const [threads,setThreads]=useState<ThreadItem[]>([]),[groups,setGroups]=useState<SavedGroup[]>([]),[selected,setSelected]=useState(initialId),[creating,setCreating]=useState(false),[title,setTitle]=useState(''),[displayName,setDisplayName]=useState(''),[groupId,setGroupId]=useState(initialGroup),[sessionId,setSessionId]=useState(initialSession),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0);
  const [listReady,setListReady]=useState(false);
  const [media,setMedia]=useState<Record<string,ChatDraftMedia>>({});
  const [drafts,setDrafts]=useState<Record<string,string>>({}),[outboxes,setOutboxes]=useState<Record<string,OutboxMessage[]>>({});
  const [destination,setDestination]=useState('Nashville, TN'),[timeZone,setTimeZone]=useState('America/Chicago');
  const creation=useRef<{key:string;id:string}|null>(null),lock=useRef(false),life=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();life.current=c;void Promise.all([(client.token||demo?client.call<ThreadItem[]>('/threads','GET',undefined,c.signal):Promise.resolve([])),client.groups(c.signal)]).then(([list,owned])=>{if(c.signal.aborted)return;setListReady(true);setError('');setThreads(list.length?list:initialId?[{id:initialId,title:'Joined outing',groupId:initialGroup,groupName:'Joined conversations',sessionId:initialSession}]:[]);setGroups(owned);if(!initialGroup&&owned[0])setGroupId(owned[0].id);}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Could not load conversations.');});return()=>c.abort();},[client,reload,initialGroup,initialId,initialSession,demo]);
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
  function create(){if(canLeave()){setCreating(true);setListOpen(false);}}
  return <div ref={shell} className={'chat-shell'+(listOpen?' show-list':'')+(demo?' demo-shell':'')+(!sidebarOpen&&selected&&!creating?' sidebar-collapsed':'')} onClickCapture={event=>{
    const anchor=(event.target as Element).closest('a');
    if(anchor&&anchor.getAttribute('href')?.startsWith('/')&&!canLeave())event.preventDefault();
  }}>
    <DotField active dimmed/>
    <header className="chat-app-header">
      <a className="brand" href="/" aria-label="Fuzl workspace"><Logo size={32}/><span>Fuzl</span></a>
      <PrimaryNavigation current="conversations"/>
      {signOut&&<ChatAccount client={client} logout={signOut} onSave={()=>setReload(n=>n+1)}/>}
    </header>
    <div className="chat-layout">
      <aside id="chat-sidebar" className="chat-sidebar">
        <div className="chat-list-heading"><h2>Conversations</h2>
          <button type="button" aria-label="Collapse conversation list" aria-expanded={sidebarOpen} aria-controls="chat-sidebar" className="quiet desktop-only" onClick={()=>{toggleSidebar();requestAnimationFrame(()=>sidebarToggle.current?.focus());}}>‹</button>
        </div>
        {groups.length>0&&<button className="new-chat" onClick={create}><Icon name="plus"/>New chat</button>}
        {threads.map(t=><button key={t.id} aria-pressed={selected===t.id&&!creating} className="chat-choice" onClick={()=>open(t.id)}>
          <Icon name="chat"/><span>{t.title}<small className="chat-choice-preview" title={t.groupName}>{t.preview??t.groupName}</small></span>
        </button>)}
        {!listReady&&!error&&<p role="status">Loading chats…</p>}
        {listReady&&!threads.length&&<p>Start a chat in your group or open an invitation.</p>}
        <div className="chat-links">
          <details><summary>Troubleshooting</summary><button className="quiet" onClick={()=>setReload(n=>n+1)}>Refresh conversations</button></details>
          <a href="/?view=groups">Manage groups</a>
        </div>
        {error&&listOpen&&<p role="alert">{error}</p>}
      </aside>
    <main className="chat-main">{creating?<section className="chat-create"><h1>New chat</h1><p>Messages are saved. The chat starts with a blank plan. Private session details stay private.</p><form onSubmit={event=>{event.preventDefault();if(lock.current||!title.trim()||!displayName.trim()||!groupId)return;lock.current=true;setBusy(true);setError('');const key=JSON.stringify([groupId,sessionId,title,displayName,destination,timeZone]);if(creation.current?.key!==key)creation.current={key,id:newRecordId()};void client.call<ChatThread>('/threads','POST',{creationId:creation.current.id,groupId,title:title.trim(),displayName:displayName.trim(),...(destination.trim()?{destination:{label:destination.trim(),timeZone}}:{}),...(sessionId?{sessionId}:{})},life.current?.signal).then(value=>{const thread=chatThreadSchema.parse(value);open(thread.id);setThreads(old=>[{id:thread.id,title:thread.title,groupId:thread.groupId,groupName:thread.groupName,sessionId:thread.sessionId},...old.filter(t=>t.id!==thread.id)]);setTitle('');creation.current=null;}).catch(e=>setError(e instanceof Error?e.message:'Thread creation failed. Retry with the same fields.')).finally(()=>{lock.current=false;setBusy(false);});}}>
      <label className="field">Owned group<select value={groupId} onChange={e=>{setGroupId(e.target.value);setSessionId('');}} required>{groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label><label className="field">Outing name<input required maxLength={100} value={title} placeholder="Friday night" onChange={e=>setTitle(e.target.value)}/></label><label className="field">Outing destination<input maxLength={100} value={destination} onChange={e=>setDestination(e.target.value)} placeholder="Nashville, TN"/></label><label className="field">Outing time zone<select value={timeZone} onChange={e=>setTimeZone(e.target.value)}><option>America/Chicago</option><option>America/New_York</option><option>America/Denver</option><option>America/Los_Angeles</option></select></label><label className="field">Your conversation name<input required maxLength={60} value={displayName} placeholder="Alex" onChange={e=>setDisplayName(e.target.value)}/></label>{sessionId&&<p className="note">Connected to the selected saved session. Its private facts and sources will not be copied into chat.</p>}<button className="primary" disabled={busy||!title.trim()||!displayName.trim()||!groupId}>{busy?'Creating…':'Create chat'}</button><button type="button" className="quiet" onClick={()=>{setCreating(false);setListOpen(!selected);}}>Cancel</button></form></section>:selected?<ChatRoom reopenSidebar={!sidebarOpen?<button ref={sidebarToggle} type="button" className="quiet desktop-only" aria-expanded={sidebarOpen} aria-controls="chat-sidebar" aria-label="Open conversation list" onClick={()=>{toggleSidebar();requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>(".chat-list-heading button")?.focus());}}>›</button>:null} showList={()=>setListOpen(true)} key={selected} id={selected} client={client} demo={demo} draft={drafts[selected]??''} media={media[selected]??emptyChatDraft} onMedia={value=>setMedia(old=>({...old,[selected]:value}))} onDraft={text=>setDrafts(old=>({...old,[selected]:text}))} outbox={outboxes[selected]??[]} onOutbox={updateOutbox} onRenamed={()=>setReload(n=>n+1)}/>:<section className="chat-welcome"><h1>A place to figure it out.</h1><p>Choose an outing conversation. Plans, votes and RSVPs stay connected to its saved session.</p>{groups.length>0?<button className="primary" onClick={create}>New chat</button>:<a href="/?view=groups">Sign in or create an owned group →</a>}</section>}{error&&!listOpen&&<p role="alert" className="validation-error">{error}</p>}</main></div>
  </div>;
}
