import {AttachmentList} from './ChatImages';
import ChatComposer,{emptyChatDraft} from './ChatComposer';
import type {ChatDraftMedia} from './ChatComposer';
import {avatarPath} from './MentionOptions';
import {fuzlCommand} from './mentions';
import PlanSoFar,{visibleChatPlan} from './PlanSoFar';
import {useLayoutPreference} from './layout';
import ChatTimeline from './ChatTimeline';
import { Actions,Avatar,zoneName } from './ChatDetails';
import Logo from '../ui/Logo';
import Icon from '../ui/Icon';
import { newRecordId } from '@fuzl/planning';
import { useCallback,useEffect,useLayoutEffect,useRef,useState } from 'react';
import { chatThreadSchema,chatPageSchema,chatMessageSchema,chatRequestResultSchema } from '@fuzl/planning';
import type { ChatThread,ChatMessage,ChatRequest,ChatRequestInput } from '@fuzl/planning';
import type { ChatClient,Connection } from './client';
import { ChatFailure } from './client';
import { reconcileMessages,remainingOutbox,nearConversationBottom,prependScrollTop } from './messageState';
import type { OutboxMessage } from './messageState';
import { ShortlistProvider } from '../ballots/context';

import AIActivity from '../ui/AIActivity';
import type { AIPhase } from '../ui/AIActivity';

import ChatPlanPanel from './ChatPlanPanel';
import ChatPeopleManagement from './ChatPeopleManagement';
export interface RoomProps {reopenSidebar?:React.ReactNode;showList:()=>void;id:string;client:ChatClient;draft:string;media:ChatDraftMedia;onMedia:(media:ChatDraftMedia)=>void;onDraft:(text:string)=>void;outbox:OutboxMessage[];onOutbox:(update:(old:OutboxMessage[])=>OutboxMessage[])=>void;onRenamed:()=>void;demo?:boolean}
export default function ChatRoom(props:RoomProps){return <ShortlistProvider><Room {...props}/></ShortlistProvider>;}
function Room({reopenSidebar,showList,id,client,draft,media,onMedia,onDraft,outbox,onOutbox,onRenamed,demo=false}:RoomProps){
  const [showPlanPanel,togglePlanPanel]=useLayoutPreference('plan');
  const timeEditor=useRef<(()=>void)|null>(null);
  const paneToggle=useRef<HTMLButtonElement>(null);
  const [thread,setThread]=useState<ChatThread|null>(null),[messages,setMessages]=useState<ChatMessage[]>([]),[error,setError]=useState(''),[connection,setConnection]=useState<Connection>('connecting'),[revoked,setRevoked]=useState(false),[round,setRound]=useState(0),[older,setOlder]=useState(false),[loadingOlder,setLoadingOlder]=useState(false),[unread,setUnread]=useState(0),[tab,setTab]=useState<'chat'|'plan'|'people'>('chat');
  const [activeKind,setActiveKind]=useState<'plan'|'question'>('plan'),[localResult,setLocalResult]=useState<ChatRequest|null>(null);
  const [phase,setPhase]=useState<AIPhase>('idle'),[run,setRun]=useState(0),[aiBusy,setAiBusy]=useState(false),[source,setSource]=useState<ChatMessage|null>(null),[referenceDate,setReferenceDate]=useState('');
  const [name,setName]=useState('');
  const cursor=useRef(0),target=useRef(0),syncing=useRef(false),life=useRef(new AbortController()),scroll=useRef<HTMLDivElement>(null),bottom=useRef(true),prepending=useRef(false),pendingRequest=useRef<ChatRequestInput|null>(null),aiController=useRef<AbortController|null>(null),lock=useRef(false),sending=useRef(new Set<string>()),composer=useRef<HTMLTextAreaElement>(null),viewportFrame=useRef<number|null>(null),editVersion=useRef(0),composerAttempt=useRef<{version:number;id:string}|null>(null);
  const invite=useRef<HTMLDetailsElement>(null);
  const ready=!!thread&&!revoked;
  const scrollTop=useRef(0),boxHeight=useRef(0);
  useLayoutEffect(()=>{
    if(tab!=='chat'||!thread)return;
    const input=composer.current,box=scroll.current;
    if(input){
      input.style.height='auto';
      input.style.height=input.scrollHeight+'px';
    }
    if(box)box.scrollTop=bottom.current?box.scrollHeight:scrollTop.current;
  },[draft,tab,thread]);
  useEffect(()=>{
    const box=scroll.current;
    if(!box||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>{
      if(!box.clientHeight)return;
      boxHeight.current=box.clientHeight;
      box.scrollTop=bottom.current?box.scrollHeight:scrollTop.current;
    });
    observer.observe(box);
    return ()=>observer.disconnect();
  },[ready]);
  const [imagePrompt,setImagePrompt]=useState<{messageId:string;attachmentId:string}|null>(null);
  const [reference,setReference]=useState('');
  const [copied,setCopied]=useState(false);
  const handleError=useCallback((failure:unknown)=>{
    const api=failure instanceof ChatFailure ? failure : null;
    if(api && (['chat_access_revoked','chat_identity','session_expired'].includes(api.code??'') || !api.code && [401,403].includes(api.status))){
      setRevoked(true);setThread(null);setMessages([]);setSource(null);setConnection('revoked');
    }
    setCopied(false);
    setReference(api?.reference && /^[\da-f-]{36}$/i.test(api.reference) ? api.reference : '');
    const upstream=api?.code?.startsWith('provider_') || api?.code==='quota_exceeded';
    setError(upstream?'Gemini couldn’t finish this request. Your shared plan is still here. Check the previous request before starting another.'
      :failure instanceof Error?failure.message:'Could not update the conversation. Your draft is still here.');
  },[]);
  const refresh=useCallback(async()=>{const data=chatThreadSchema.parse(await client.call(`/threads/${id}`,'GET',undefined,life.current.signal));if(!life.current.signal.aborted)setThread(data);return data;},[client,id]);
  useEffect(()=>{const c=new AbortController();life.current=c;
    void Promise.all([client.call(`/threads/${id}`,'GET',undefined,c.signal),client.call(`/threads/${id}/messages`,'GET',undefined,c.signal)]).then(([raw,page])=>{if(c.signal.aborted)return;const t=chatThreadSchema.parse(raw),p=chatPageSchema.parse(page);setThread(t);setMessages(p.messages);cursor.current=p.version;target.current=p.version;setOlder(p.hasOlder);setName(t.title);onOutbox(old=>remainingOutbox(old.map(o=>({...o,state:'failed'})),p.messages));}).catch(e=>{if(!c.signal.aborted)handleError(e);});
    return()=>{c.abort();aiController.current?.abort();if(viewportFrame.current!==null)cancelAnimationFrame(viewportFrame.current);};
    // onOutbox writes to the selected thread's parent slot; it does not select identities.
  },[client,id,round,handleError,onOutbox]);
  const sync=useCallback(async()=>{
    if(syncing.current||life.current.signal.aborted)return;syncing.current=true;
    try{for(let pass=0;pass<4&&cursor.current<target.current;pass++){
      const [raw,page]=await Promise.all([client.call(`/threads/${id}`,'GET',undefined,life.current.signal),client.call(`/threads/${id}/messages?changesAfter=${cursor.current}`,'GET',undefined,life.current.signal)]);
      if(life.current.signal.aborted)return;const next=chatThreadSchema.parse(raw),changes=chatPageSchema.parse(page);setThread(next);
      if(changes.reset){setMessages([]);setSource(null);setConnection('disconnected');setError('Many messages changed while disconnected. Reload current messages; your unsent text is kept.');return;}
      setMessages(old=>reconcileMessages(old,changes.messages));onOutbox(old=>remainingOutbox(old,changes.messages));cursor.current=changes.version;
      if(!bottom.current&&changes.messages.some(m=>!m.deleted&&m.kind!=='system'))setUnread(n=>n+1);
    }}catch(e){if(!life.current.signal.aborted)handleError(e);}finally{syncing.current=false;}
  },[client,id,handleError,onOutbox]);

  useEffect(()=>{if(!ready||!client.watch)return;const c=new AbortController();void client.watch(id,version=>{target.current=Math.max(target.current,version);void sync();},state=>{setConnection(state);if(state==='revoked'){setRevoked(true);setThread(null);setMessages([]);setSource(null);aiController.current?.abort();}},c.signal);return()=>c.abort();},[client,id,ready,sync,round]);
  useEffect(()=>{if(!bottom.current||prepending.current)return;viewportFrame.current=requestAnimationFrame(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;});return()=>{if(viewportFrame.current!==null)cancelAnimationFrame(viewportFrame.current);};},[messages,outbox]);
  async function olderMessages(){if(loadingOlder||!messages.length)return;const oldHeight=scroll.current?.scrollHeight??0,oldTop=scroll.current?.scrollTop??0;setLoadingOlder(true);prepending.current=true;try{const p=chatPageSchema.parse(await client.call(`/threads/${id}/messages?before=${messages[0].sequence}`,'GET',undefined,life.current.signal));setMessages(old=>reconcileMessages(old,p.messages));setOlder(p.hasOlder);viewportFrame.current=requestAnimationFrame(()=>{if(scroll.current)scroll.current.scrollTop=prependScrollTop(oldTop,oldHeight,scroll.current.scrollHeight);prepending.current=false;});}catch(e){handleError(e);prepending.current=false;}finally{setLoadingOlder(false);}}
  async function makePlan(kind:'plan'|'question'='plan',question?:string,participantId?:string,requestId?:string){
    if(!thread||lock.current)return;if(kind==='plan'&&!thread.me.canAI){setError('Ask the organizer to make a plan; your messages remain available.');return;}
    lock.current=true;setAiBusy(true);setActiveKind(kind);setPhase('thinking');setRun(n=>n+1);setError('');setReference('');const c=new AbortController();aiController.current=c;
    const input:ChatRequestInput={requestId:requestId??newRecordId(),kind,contentVersion:thread.contentVersion,sharedVersion:thread.sharedVersion,...(question?{question}:{}),...(participantId?{participantId}:{}),...(referenceDate?{referenceDate}:{})};pendingRequest.current=input;
    try{const value=chatRequestResultSchema.parse(await client.call(`/threads/${id}/requests`,'POST',input,c.signal));if(c.signal.aborted)return;setLocalResult(value);setThread(old=>old?{...old,requests:[value,...old.requests.filter(r=>r.id!==value.id)]}:old);if(value.state==='ready')setPhase('success');else{setPhase('error');setError(value.message);}await refresh();target.current=Math.max(target.current,(await client.call<ChatThread>(`/threads/${id}`,'GET',undefined,life.current.signal)).version);await sync();}
    catch(e){if(c.signal.aborted)return;setPhase('error');handleError(e);}finally{if(aiController.current===c){aiController.current=null;lock.current=false;setAiBusy(false);}}
  }
  async function send(item?:OutboxMessage){
    if(!thread||revoked)return;if(!item&&(!composerAttempt.current||composerAttempt.current.version!==editVersion.current))composerAttempt.current={version:editVersion.current,id:newRecordId()};const next=item??{submissionId:composerAttempt.current!.id,memberId:thread.me.id,text:draft,mentions:media.mentions,images:media.images.map(image=>image.data),author:thread.me.name,createdAt:new Date().toISOString(),state:'sending' as const};
    if(!next.text.trim()&&!next.images?.length||next.text.length>1000||next.memberId!==thread.me.id||sending.current.has(next.submissionId))return;
    sending.current.add(next.submissionId);if(!item){onOutbox(old=>[...old,next]);onDraft('');onMedia(emptyChatDraft);}else onOutbox(old=>old.map(o=>o.submissionId===next.submissionId?{...o,state:'sending'}:o));setError('');
    try{const saved=chatMessageSchema.parse(await client.call(`/threads/${id}/messages`,'POST',{submissionId:next.submissionId,text:next.text,...(next.images?.length?{images:next.images}:{}),...(next.mentions?.length?{mentions:next.mentions}:{})},life.current.signal));if(life.current.signal.aborted)return;setMessages(old=>reconcileMessages(old,[saved]));onOutbox(old=>remainingOutbox(old,[saved]));await refresh();
      const command=fuzlCommand(next.text,next.mentions);
      if(command?.question){
        const latest=await refresh();
        const input:ChatRequestInput={requestId:next.submissionId,kind:command.kind,question:command.question.slice(0,300),contentVersion:latest.contentVersion,sharedVersion:latest.sharedVersion};
        void explicitMention(input);
      }

    }catch(e){onOutbox(old=>old.map(o=>o.submissionId===next.submissionId?{...o,state:'failed'}:o));if(!life.current.signal.aborted)handleError(e);}finally{sending.current.delete(next.submissionId);}
  }
  async function explicitMention(input:ChatRequestInput){
    if(lock.current)return;lock.current=true;setAiBusy(true);setActiveKind(input.imageId?'plan':input.kind);setPhase('thinking');setRun(n=>n+1);setError('');setReference('');const c=new AbortController();aiController.current=c;pendingRequest.current=input;
    try{const result=chatRequestResultSchema.parse(await client.call(`/threads/${id}/requests`,'POST',input,c.signal));if(!c.signal.aborted){setLocalResult(result);setThread(old=>old?{...old,requests:[result,...old.requests.filter(r=>r.id!==result.id)]}:old);setPhase(result.state==='ready'?'success':'error');if(result.state!=='ready')setError(result.message);await refresh();}}
    catch(e){if(!c.signal.aborted){setPhase('error');handleError(e);}}finally{if(aiController.current===c){aiController.current=null;lock.current=false;setAiBusy(false);}}
  }
  async function checkReceipt(){
    const previous=pendingRequest.current;
    if(!previous||lock.current)return;
    lock.current=true;
    try{
      const result=chatRequestResultSchema.parse(await client.call(
        `/threads/${id}/requests/${previous.requestId}`,'GET',undefined,life.current.signal,
      ));
      await refresh();
      if(result.state==='ready'||result.state==='applied'){
        setLocalResult(result);setPhase('success');setError('');setTab('plan');
      }else{
        setError(result.state==='pending'?'Fuzl is still working. Check this request again in a moment.':result.message);
      }
    }catch(failure){handleError(failure);}
    finally{lock.current=false;}
  }
  function cancel(){const request=pendingRequest.current;aiController.current?.abort();aiController.current=null;lock.current=false;setAiBusy(false);setPhase('cancelled');if(request)void client.call(`/threads/${id}/requests/${request.requestId}/cancel`,'POST',{},life.current.signal).then(refresh).catch(handleError);}
  async function readSource(messageId:string){try{const value=chatMessageSchema.parse(await client.call(`/threads/${id}/messages/${messageId}`,'GET',undefined,life.current.signal));if(!life.current.signal.aborted)setSource(value);}catch(e){handleError(e);}}
  const goPlan=()=>{setTab('plan');requestAnimationFrame(()=>document.querySelector<HTMLElement>('.chat-plan-pane h2')?.focus());};
  const latest=thread?.requests.find(r=>r.kind==='plan'&&r.state!=='failed'&&r.state!=='cancelled')??null;
  if(!thread||revoked)return <section className="chat-access"><button className="quiet mobile-only" onClick={showList}>← Chats</button><h1>{revoked?'Conversation access ended':error?'Couldn’t open this chat':'Opening your outing…'}</h1><p role={error?'alert':'status'}>{error||(revoked?'Check the invitation with your organizer.':'Loading messages and plan…')}</p>{draft&&<label className="field">Your unsent draft<textarea value={draft} readOnly/></label>}{(revoked||error)&&<button onClick={()=>{setError('');setRevoked(false);setRound(n=>n+1);}}>Check access again</button>}</section>;
  const organizer=thread.me.role==='organizer';
  const roster=thread.members.filter(m=>m.active);
  const count=roster.length;
  const visiblePlan=visibleChatPlan(thread,latest);
  const destination=thread.destination;
  const metadata=destination&&'Outing destination: '+destination.label+'. Local times for this outing use '+destination.timeZone+'. Proposed times still need confirmation.';
  const accessReason=!thread.me.canAI?'Only people with planning access can make a plan.'
    :import.meta.env?.PROD&&thread.me.identity==='guest'?'Sign in with a permitted account to make a plan.'
    :thread.requests.some(r=>r.state==='pending'&&r.kind==='plan')?'Planning in progress…':'';
  const disabledReason=accessReason||(!older&&!messages.some(m=>m.kind==='person'&&!m.deleted&&!(m.sequence===1&&m.text===metadata)&&!!m.text?.trim()&&!fuzlCommand(m.text,m.mentions))?'Send an outing idea first.':'');
  function openInvite(){
    setTab('people');
    requestAnimationFrame(()=>{
      if(invite.current){
        invite.current.open=true;
        const pane=invite.current.closest('.chat-people');
        if(pane)pane.scrollTop=0;
        invite.current.querySelector('summary')?.focus({preventScroll:true});
      }
    });
  }
  function removeMessage(messageId:string){
    if(!window.confirm('Remove this message from history and future AI context? Derived claims will need review. Published plans stay unchanged.'))return;
    void client.call('/threads/'+id+'/messages/'+messageId,'DELETE',undefined,life.current.signal)
      .then(async()=>{const data=await refresh();target.current=Math.max(target.current,data.version);return sync();}).catch(handleError);
  }
  function leave(memberId:string){
    if(!window.confirm(organizer?'Remove this person’s access to the chat?':'Leave this conversation and lose access to its history?'))return;
    void client.call('/threads/'+id+'/members/'+memberId,'DELETE',undefined,life.current.signal).then(async()=>{
      if(organizer)await refresh();else{setRevoked(true);setThread(null);setMessages([]);onRenamed();}
    }).catch(handleError);
  }
  return <div className={'chat-room tab-'+tab+(showPlanPanel?' with-plan-panel':'')}>
    <header className="chat-room-header">
      <button className="quiet mobile-only back-chats" aria-label="Conversation list" onClick={showList}>‹</button>
      {reopenSidebar}<div className="chat-title"><h1 title={thread.title}>{thread.title}</h1>
        <div className="chat-title-meta"><div className="chat-roster-preview" aria-label="Current members">
          {roster.slice(0,3).map(member=><Avatar key={member.id} id={member.id} name={member.name} client={client} path={avatarPath(id,member)}/>)}
          {organizer&&<button type="button" className="quiet roster-invite" aria-label="Invite people" onClick={openInvite}>+</button>}
        </div><p><span className={'signal '+connection} role="status" aria-label={demo?'Simulated connection':connection} title={demo?'Simulated connection':connection}/>
          {[count+(count===1?' person':' people'),thread.destination?.label,zoneName(thread.destination?.timeZone)].filter(Boolean).join(' · ')}</p></div>
      </div>
      {tab==='chat'&&!showPlanPanel&&<button type="button" ref={paneToggle} className="quiet plan-panel-toggle" aria-controls="chat-plan-so-far"
        aria-expanded={false} onClick={()=>{togglePlanPanel();requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('#chat-plan-so-far button')?.focus());}}>Plan panel</button>}
      {organizer&&tab!=='people'&&<button className="invite-shortcut" onClick={openInvite}><Icon name="users"/>Invite</button>}
    </header>
    <div className="chat-toolbar">
      <nav className="chat-tabs" aria-label="Conversation views">
        {(['chat','plan','people'] as const).map(view=><button key={view} aria-current={tab===view?'page':undefined} onClick={()=>setTab(view)}>{view[0].toUpperCase()+view.slice(1)}</button>)}
      </nav>
      {tab==='chat'&&<button type="button" className="chat-make" disabled={aiBusy||!!disabledReason} aria-describedby="plan-disclosure" onClick={()=>void makePlan()}>
        <Logo size={22}/>Make a plan
      </button>}
    </div>
    {['reconnecting','disconnected'].includes(connection)&&<div role="status" className="chat-warning">
      {connection==='disconnected'?'Disconnected. Your draft is kept.':'Reconnecting… Your draft is kept.'}
      {connection==='disconnected'&&<button onClick={()=>setRound(n=>n+1)}>Reconnect</button>}
    </div>}
    {error&&<div className="validation-error chat-error">
      <span role="alert">{error}</span>
      {reference&&<details><summary>Diagnostic details</summary><code>{reference}</code>
        <button className="quiet" onClick={()=>void navigator.clipboard?.writeText(reference).then(()=>setCopied(true)).catch(()=>setCopied(false))}>{copied?'Copied':'Copy reference'}</button>
      </details>}
      {!aiBusy&&phase==='error'&&<button onClick={()=>{void checkReceipt();}}>Check previous request</button>}
      <button className="quiet" onClick={()=>setError('')}>Dismiss</button>
    </div>}
    <section className="chat-conversation" aria-label="Conversation" hidden={tab!=='chat'}>
      <div className="chat-privacy">
        <span id="plan-disclosure">{(disabledReason&&!aiBusy?disabledReason+' ':'')+(demo?'Simulation · no AI or saved messages':'Planning sends chat to Gemini. Google may review and use it for improvement.')}</span>
        <details><summary>Privacy &amp; AI</summary>
          <div><p>{demo?'This demo is simulated. In a real chat, messages':'Messages'} are saved and visible to members who join later. Keep sensitive details out of chat.</p>
            <p>Make a plan or sending @Fuzl make a plan sends up to 40 recent eligible messages (6,000 characters) and the optional reference date to Google Gemini. A second call can choose an activity from labels and a shared window. Unpaid content may be used for improvement and human review. Private session details stay out.</p>
            <p>Ask @Fuzl about recorded availability, preferences or budgets without AI. Imported chats and screenshots remain temporary.</p>
            <label className="field">Conversation date · optional<input type="date" value={referenceDate} onChange={e=>setReferenceDate(e.target.value)}/></label>
          </div>
        </details>
      </div>
      {visiblePlan&&<button className="chat-plan-pin" onClick={goPlan}><strong>{visiblePlan.applied?'Plan applied':'New suggestion'}</strong> <span>{visiblePlan.plan?.proposal?.activity??'Open Plan'} →</span></button>}
      <div className="chat-messages" ref={scroll} role="region" aria-label="Messages" tabIndex={0} onScroll={()=>{
        const box=scroll.current;
        if(!box?.clientHeight||prepending.current)return;
        // Resizing the visual viewport can dispatch scroll before ResizeObserver.
        if(boxHeight.current && boxHeight.current!==box.clientHeight)return;
        scrollTop.current=box.scrollTop;
        bottom.current=nearConversationBottom(box.scrollHeight,box.scrollTop,box.clientHeight);
        if(bottom.current)setUnread(0);
      }}>
        {older&&<button className="quiet chat-older" disabled={loadingOlder} onClick={()=>void olderMessages()}>{loadingOlder?'Loading earlier messages…':'Load earlier messages'}</button>}
        {!messages.length&&!outbox.length&&<div className="chat-empty"><Logo/><h2>Start with an idea.</h2><p>Ask who’s free, share a budget, or suggest something to do.</p></div>}
        <ChatTimeline client={client} thread={thread} metadata={metadata} messages={messages} demo={demo} onDelete={removeMessage} onPlan={goPlan}
          onTime={requestId=>{if(latest?.id===requestId){setTab('plan');timeEditor.current?.();}}}
          onDraft={text=>{if(draft.trim()&&!window.confirm('Replace the current draft?'))return;editVersion.current++;onDraft(text.slice(0,1000));onMedia({...media,mentions:[]});composer.current?.focus();}}
          onImageAsk={!accessReason&&!aiBusy?(messageId,attachmentId)=>setImagePrompt({messageId,attachmentId}):undefined}
          onAsk={person=>void makePlan('question','When is this person available?',person)} onSource={message=>void readSource(message)}/>
        {remainingOutbox(outbox,messages).map(item=><article className="chat-message is-mine is-optimistic" key={item.submissionId}>
          <div className="chat-bubble"><small role="status">{item.state==='sending'?(item.images?.length?'Uploading images…':'Sending…'):'Not sent'}</small>
            <p>{item.text}</p>{item.state==='failed'&&<><button onClick={()=>void send(item)}>Retry send</button><button className="quiet" onClick={()=>{if(window.confirm('Discard this unsent message?'))onOutbox(old=>old.filter(entry=>entry.submissionId!==item.submissionId));}}>Discard</button></>}</div></article>)}
        {localResult&&thread.requests.some(r=>r.id===localResult.id&&r.state==='ready')&&!messages.some(m=>m.requestId===localResult.id)&&
          <aside className="chat-source"><strong>{demo?'Simulated response ready':'Response ready'}</strong>
            <p>{localResult.plan?.followUp??localResult.answer?.text}</p>
            {localResult.answer?.items.map(item=><p key={item.factId}>{item.text}</p>)}
            {localResult.plan&&<button onClick={goPlan}>View plan</button>}</aside>}
      </div>
      {unread>0&&<button className="chat-new-messages" onClick={()=>{bottom.current=true;setUnread(0);if(scroll.current){scroll.current.scrollTop=scroll.current.scrollHeight;scrollTop.current=scroll.current.scrollTop;}}}>New messages ↓</button>}
      {imagePrompt&&tab==='chat'&&<aside className="chat-source" aria-label="Confirm image reading">
        <strong>Read the selected image?</strong>
        <p>This sends only the image you selected to Google Gemini. Google may review it and use it for improvement. Review its reading before using it.</p>
        <button className="primary" onClick={()=>{
          const imageId=imagePrompt.attachmentId;setImagePrompt(null);
          void explicitMention({requestId:newRecordId(),kind:'question',question:'Read the selected image',
            contentVersion:thread.contentVersion,sharedVersion:thread.sharedVersion,imageId});
        }}>Read image with Gemini</button>
        <button className="quiet" onClick={()=>setImagePrompt(null)}>Cancel</button>
      </aside>}
      {source&&<aside className="chat-source"><strong>{source.author} · {new Date(source.createdAt).toLocaleString()}</strong>
        <blockquote>{source.deleted?'Source removed. Review the claim.':source.text}</blockquote>{!!source.attachments?.length&&<AttachmentList client={client} threadId={id} attachments={source.attachments}/>}<button onClick={()=>setSource(null)}>Close source</button></aside>}
      {phase!=='idle'&&<div className={'chat-progress '+(aiBusy?'running':'settled')}>
        <AIActivity phase={phase} run={run} label={aiBusy?(activeKind==='plan'?'Fuzl is planning…':'Checking the shared plan…'):undefined}/>
        {aiBusy&&<button onClick={cancel}>Cancel request</button>}
      </div>}
      <ChatComposer thread={thread} client={client} input={composer} text={draft} media={media} busy={aiBusy}
        disabledReason={disabledReason} onChange={(text,files)=>{editVersion.current++;onDraft(text);onMedia(files);}} send={()=>void send()}/>
    </section>
    {tab==='chat'&&showPlanPanel&&<PlanSoFar thread={thread} latest={latest} onPlan={goPlan} close={()=>{
      togglePlanPanel();requestAnimationFrame(()=>paneToggle.current?.focus());
    }}/>}
    <section className="chat-plan-pane" hidden={tab!=='plan'}>
      <ChatPlanPanel timing={timeEditor} thread={thread} client={client} proposal={latest} onRefresh={async()=>{await refresh();}} demo={demo} onChat={()=>{setTab('chat');requestAnimationFrame(()=>composer.current?.focus());}}/>
    </section>
    <section className="chat-people" hidden={tab!=='people'}>
      <div className="chat-roster">
        <h2>People</h2>
        {organizer&&<ChatPeopleManagement thread={thread} invite={invite} client={client} demo={demo} onRefresh={async()=>{await refresh();}}/>}
        <div className="chat-members">{thread.members.map(member=><article key={member.id}>
          <Avatar name={member.name} id={member.id} client={client} path={avatarPath(id,member)}/>
          <strong>{member.name}{member.id===thread.me.id&&<small> · You</small>}</strong>
          {member.role==='organizer'&&<span>Organizer</span>}
          {!member.active?<small>Access ended</small>:(organizer&&member.role!=='organizer'||!organizer&&member.id===thread.me.id)&&
            <Actions label={'Actions for '+member.name}><button onClick={()=>leave(member.id)}>{organizer?'Remove participant':'Leave conversation'}</button></Actions>}
        </article>)}<p>Joining the chat doesn’t count as an RSVP.</p></div>
        {organizer&&<details className="chat-rename"><summary>Rename this outing</summary>
          <input aria-label="Thread title" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
          <button onClick={()=>void client.call('/threads/'+id,'PUT',{title:name,version:thread.version},life.current.signal).then(refresh).then(onRenamed).catch(handleError)}>Save thread name</button>
        </details>}
      </div>
    </section>
  </div>;
}
