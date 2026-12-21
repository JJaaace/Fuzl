import { validateLoadedSession } from '../accounts/api';
import SavedGroups from '../accounts/SavedGroups';
import {AttachmentList} from './ChatImages';
import ChatComposer,{emptyChatDraft} from './ChatComposer';
import type {ChatDraftMedia} from './ChatComposer';
import {avatarPath} from './MentionOptions';
import {fuzlCommand} from './mentions';
import PlanSoFar from './PlanSoFar';
import {useLayoutPreference} from './layout';
import ChatRail from './ChatRail';
import ChatTimeline from './ChatTimeline';
import { Actions,ChatAvatar,localClock,zoneName } from './ChatDetails';
import Logo from '../ui/Logo';
import Icon from '../ui/Icon';
import { useSiteNavigation } from '../ui/SiteNavigation';
import { chatVenueInputSchema, chatVenueIntentSchema, newRecordId, proposalWindow } from '@fuzl/planning';
import { useCallback,useEffect,useId,useLayoutEffect,useRef,useState } from 'react';
import { chatThreadSchema,chatPageSchema,chatMessageSchema,chatRequestResultSchema } from '@fuzl/planning';
import type { ChatThread,ChatMessage,ChatRequest,ChatRequestInput,ChatVenueIntent,ChatVenueInput,SavedSession } from '@fuzl/planning';
import type { ChatClient,Connection } from './client';
import { ChatFailure } from './client';
import { reconcileMessages,remainingOutbox,nearConversationBottom,prependScrollTop } from './messageState';
import type { OutboxMessage } from './messageState';
import { ShortlistProvider } from '../ballots/context';

import FuzlThinking,{thinkingClock} from './FuzlThinking';
import type { ThinkingPhase } from './FuzlThinking';

import ChatPlanPanel from './ChatPlanPanel';
import VenueSearchDialog from './ChatVenueSearch';
import CrewPeople from './CrewPeople';
export interface RoomProps {showList:()=>void;id:string;client:ChatClient;draft:string;media:ChatDraftMedia;onMedia:(media:ChatDraftMedia)=>void;onDraft:(text:string)=>void;outbox:OutboxMessage[];onOutbox:(update:(old:OutboxMessage[])=>OutboxMessage[])=>void;onRenamed:()=>void;onOpenSession?:(saved:SavedSession,focusOuting?:boolean)=>void;onGroupConversation:(groupId:string,sessionId?:string)=>void;demo?:boolean}
export default function ChatRoom(props:RoomProps){return <ShortlistProvider><Room {...props}/></ShortlistProvider>;}
function Room({showList,id,client,draft,media,onMedia,onDraft,outbox,onOutbox,onRenamed,onOpenSession,onGroupConversation,demo=false}:RoomProps){
  const [showPlanPanel,togglePlanPanel]=useLayoutPreference('plan');
  const venueDialog = useRef<HTMLDialogElement>(null);
  const settingsId = useId();
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const settings = useRef<HTMLDivElement>(null);
  const [venueEditor,setVenueEditor]=useState<{initial?:ChatVenueIntent;onlyArea:boolean;revision:number}>({onlyArea:true,revision:0});
  const [venueIntent,setVenueIntent]=useState<ChatVenueIntent>();
  const [preference,setPreference]=useState('');
  const preferenceAttempt=useRef<{text:string;id:string}|null>(null);
  const venueFlow = !demo || new URLSearchParams(window.location.search).get('venues') === '1';
  const timeEditor=useRef<(()=>void)|null>(null);
  const [thread,setThread]=useState<ChatThread|null>(null),[messages,setMessages]=useState<ChatMessage[]>([]),[error,setError]=useState(''),[connection,setConnection]=useState<Connection>('connecting'),[revoked,setRevoked]=useState(false),[round,setRound]=useState(0),[older,setOlder]=useState(false),[loadingOlder,setLoadingOlder]=useState(false),[unread,setUnread]=useState(0),[tab,setTab]=useState<'chat'|'plan'|'people'>('chat');
  const [turn,setTurn]=useState<{input:ChatRequestInput;startedAt:number}|null>(null);
  const [localResult,setLocalResult]=useState<ChatRequest|null>(null);
  const [phase,setPhase]=useState<ThinkingPhase>('thinking'),[aiBusy,setAiBusy]=useState(false),
    [requestIssue,setRequestIssue]=useState<{text:string;reference?:string;detail?:string;action?:'check'|'retry'}|null>(null),
    [checking,setChecking]=useState(false),[sendingCommand,setSendingCommand]=useState(false),[dismissed,setDismissed]=useState(false),[source,setSource]=useState<ChatMessage|null>(null),[referenceDate,setReferenceDate]=useState('');
  const [name,setName]=useState('');
  const cursor=useRef(0),target=useRef(0),syncing=useRef(false),life=useRef(new AbortController()),scroll=useRef<HTMLDivElement>(null),bottom=useRef(true),prepending=useRef(false),pendingRequest=useRef<ChatRequestInput|null>(null),aiController=useRef<AbortController|null>(null),lock=useRef(false),sending=useRef(new Set<string>()),composer=useRef<HTMLTextAreaElement>(null),viewportFrame=useRef<number|null>(null),editVersion=useRef(0),composerAttempt=useRef<{version:number;id:string}|null>(null);
  const commandInFlight=useRef(false);
  const savedGroupPanel=useRef<HTMLDetailsElement>(null);
  const [savedGroupOpen,setSavedGroupOpen]=useState(false),[peopleSettings,setPeopleSettings]=useState(false);
  const invite=useRef<HTMLDetailsElement>(null);
  const ready=!!thread&&!revoked;
  const [privateSession,setPrivateSession]=useState<{key:string;data:SavedSession|null;error:string}|null>(null);
  const screen=useSiteNavigation()?.destination;
  const active=!screen||screen==='conversations';
  const ownedId=thread?.me.role==='organizer'&&!revoked?thread.sessionId:null;
  const ownedKey=ownedId?ownedId+':'+thread?.sharedVersion+':'+JSON.stringify(thread?.sharedSummary.facts):null;
  useEffect(()=>{
    if(!active||!ownedId||!ownedKey)return;
    const controller=new AbortController();
    void client.session(ownedId,controller.signal).then(value=>{
      if(!controller.signal.aborted)setPrivateSession({key:ownedKey,data:validateLoadedSession(value),error:''});
    }).catch(()=>{
      if(!controller.signal.aborted)setPrivateSession({key:ownedKey,data:null,error:'The organizer’s saved session could not be opened.'});
    });
    return ()=>controller.abort();
  },[active,client,ownedId,ownedKey]);
  const owned=privateSession?.key===ownedKey?privateSession:null;

  const scrollTop=useRef(0),boxHeight=useRef(0),positionedReply=useRef<string|null>(null);
  useLayoutEffect(()=>{
    if(tab!=='chat'||!thread)return;
    const input=composer.current,box=scroll.current;
    if(input){
      input.style.height='auto';
      input.style.height=input.scrollHeight+'px';
    }
    if(box)box.scrollTop=bottom.current?box.scrollHeight:scrollTop.current;
  },[draft,tab,thread,turn,phase]);
  useEffect(()=>{
    const box=scroll.current;
    if(!box||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>{
      if(!box.clientHeight)return;
      boxHeight.current=box.clientHeight;
      if(!bottom.current){box.scrollTop=scrollTop.current;return;}
      const reply=box.querySelector<HTMLElement>('.phase-success');
      if(reply&&turn&&positionedReply.current!==turn.input.requestId){
        positionedReply.current=turn.input.requestId;
        if(reply.offsetHeight>box.clientHeight-24){
          // Start a long reply at its heading on a short viewport.
          box.scrollTop+=reply.getBoundingClientRect().top-box.getBoundingClientRect().top-12;
          scrollTop.current=box.scrollTop;
          bottom.current=nearConversationBottom(box.scrollHeight,box.scrollTop,box.clientHeight);
          return;
        }
      }
      box.scrollTop=box.scrollHeight;
    });
    observer.observe(box);
    const timeline=box.querySelector('[data-chat-timeline]');
    if(timeline)observer.observe(timeline);
    return ()=>observer.disconnect();
  },[ready,turn]);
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
  },[setSource]);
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
  },[client,id,handleError,onOutbox,setSource,setUnread]);

  useEffect(()=>{if(!ready||!client.watch)return;const c=new AbortController();void client.watch(id,version=>{target.current=Math.max(target.current,version);void sync();},state=>{setConnection(state);if(state==='revoked'){setRevoked(true);setThread(null);setMessages([]);setSource(null);aiController.current?.abort();}},c.signal);return()=>c.abort();},[client,id,ready,sync,round]);
  useEffect(()=>{if(!bottom.current||prepending.current)return;viewportFrame.current=requestAnimationFrame(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;});return()=>{if(viewportFrame.current!==null)cancelAnimationFrame(viewportFrame.current);};},[messages,outbox]);
  async function olderMessages(){if(loadingOlder||!messages.length)return;const oldHeight=scroll.current?.scrollHeight??0,oldTop=scroll.current?.scrollTop??0;setLoadingOlder(true);prepending.current=true;try{const p=chatPageSchema.parse(await client.call(`/threads/${id}/messages?before=${messages[0].sequence}`,'GET',undefined,life.current.signal));setMessages(old=>reconcileMessages(old,p.messages));setOlder(p.hasOlder);viewportFrame.current=requestAnimationFrame(()=>{if(scroll.current)scroll.current.scrollTop=prependScrollTop(oldTop,oldHeight,scroll.current.scrollHeight);prepending.current=false;});}catch(e){handleError(e);prepending.current=false;}finally{setLoadingOlder(false);}}
  function makePlan(kind:'plan'|'question'='plan',question?:string,participantId?:string){
    if(!thread||commandInFlight.current)return;
    if(kind==='plan'&&!thread.me.canAI){setError('Ask the organizer to make a plan.');return;}
    if (kind === 'plan' && venueFlow) { startVenuePlan(thread); return; }
    void requestReply({requestId:newRecordId(),kind,contentVersion:thread.contentVersion,sharedVersion:thread.sharedVersion,
      ...(question?{question}:{}),...(participantId?{participantId}:{}),...(referenceDate?{referenceDate}:{})});
  }
  function openRefine(initial?:ChatVenueIntent,onlyArea=false){
    settings.current?.hidePopover?.();
    setVenueEditor(previous=>({initial,onlyArea,revision:previous.revision+1}));
    requestAnimationFrame(()=>venueDialog.current?.showModal());
  }
  function startVenuePlan(current:ChatThread){
    const parsed=chatVenueInputSchema.safeParse(venueIntent??{area:current.destination?.label??null,timeZone:current.destination?.timeZone??null});
    if(!parsed.success){openRefine(undefined,true);return;}
    void findVenues(parsed.data,current);
  }
  async function findVenues(query:ChatVenueInput,current=thread){
    if (!current?.me.canAI || lock.current || requestIssue?.action==='check' || preferenceAttempt.current && sending.current.has(preferenceAttempt.current.id)) return;
    const explicit=chatVenueIntentSchema.safeParse(query);
    if(explicit.success)setVenueIntent(explicit.data);
    if(preference.trim()){
      const text=preference.trim();
      if(preferenceAttempt.current?.text!==text)preferenceAttempt.current={text,id:newRecordId()};
      const {id:submissionId}=preferenceAttempt.current;
      sending.current.add(submissionId);setSendingCommand(true);
      try{
        const saved=chatMessageSchema.parse(await client.call(`/threads/${id}/messages`,'POST',{submissionId,text:`Planning preference: ${text}`},life.current.signal));
        if(life.current.signal.aborted)return;
        setMessages(old=>reconcileMessages(old,[saved]));setPreference(value=>value.trim()===text?'':value);
        current=await refresh();
      }catch(error){if(!life.current.signal.aborted)handleError(error);return;}
      finally{sending.current.delete(submissionId);setSendingCommand(false);}
    }
    void requestReply({requestId:newRecordId(),kind:'plan',contentVersion:current.contentVersion,
      sharedVersion:current.sharedVersion,venueIntent:query,...(referenceDate?{referenceDate}:{})});
  }
  async function hydrateReply(){
    const next=await refresh();
    target.current=Math.max(target.current,next.version);
    await sync();
  }
  function showReceipt(result:ChatRequest){
    if(result.state==='ready'&&result.plan?.venues?.kind==='venues'&&result.plan.venues.options.length)setRevealRequestId(result.id);
    setError('');
    setReference('');
    setDismissed(false);
    setLocalResult(result);
    setThread(old=>old?{...old,requests:[result,...old.requests.filter(r=>r.id!==result.id)].slice(0,12)}:old);
    if(result.state==='ready'||result.state==='applied'){
      setRequestIssue(null);
      setPhase('success');
    }else{
      setPhase(result.state==='cancelled'?'cancelled':result.state==='pending'?'pending':'error');
      const failure=result.failure;
      setRequestIssue({
        text:result.message,
        ...(failure?{reference:failure.reference,detail:`${failure.stage.replaceAll('_',' ')} · ${failure.code} · HTTP ${failure.upstreamStatus??failure.status}`}:{}),
        ...(result.state==='pending'?{action:'check'}:failure?.retryable?{action:'retry'}:{}),
      });
    }
  }
  async function readReceipt(requestId:string){
    const result=chatRequestResultSchema.parse(await client.call(
      `/threads/${id}/requests/${requestId}`,'GET',undefined,life.current.signal,
    ));
    if(result.id!==requestId)throw new Error('Unexpected request receipt');
    if(!life.current.signal.aborted){
      showReceipt(result);
      void hydrateReply().catch(failure=>{if(!life.current.signal.aborted)handleError(failure);});
    }
  }
  function showRequestError(error:unknown, checkingReceipt=false){
    const failure=error instanceof ChatFailure?error:null;
    setPhase('error');
    setDismissed(false);
    const venueFailure = failure?.code?.startsWith('places_') || failure?.code?.startsWith('venue_');
    const unknown = !failure || failure.status >= 500 && !venueFailure;
    setRequestIssue({
      text:unknown?'Fuzl couldn’t confirm the outcome. Your chat and plan are safe.':
        failure.code==='chat_receipt_missing'?'No receipt is visible yet. Check again before sending another request.':failure.message,
      reference:failure?.reference,
      detail:failure?.code,
      ...((unknown||failure?.code==='chat_receipt_missing'||!failure?.code&&checkingReceipt)?{action:'check'}:{}),
    });
    if(failure&&['chat_access_revoked','chat_identity','session_expired'].includes(failure.code??''))handleError(error);
  }
  async function requestReply(input:ChatRequestInput){
    if(lock.current||requestIssue?.action==='check')return;
    const controller=new AbortController();
    lock.current=true;
    aiController.current=controller;
    pendingRequest.current=input;
    setTurn({input,startedAt:thinkingClock()});
    setAiBusy(true);
    setPhase('thinking');
    setLocalResult(null);
    setRequestIssue(null);
    setDismissed(false);
    setCopied(false);
    setError('');
    try{
      const result=chatRequestResultSchema.parse(await client.call(`/threads/${id}/requests`,'POST',input,controller.signal));
      if(!controller.signal.aborted){
        if(result.id!==input.requestId)throw new Error('Unexpected request receipt');
        showReceipt(result);
        if (result.plan?.venues) setTab(current => current === 'people' ? current : 'plan');
        // The receipt is authoritative even if the follow-up timeline fetch fails.
        void hydrateReply().catch(failure=>{if(!life.current.signal.aborted)handleError(failure);});
      }
    }catch(failure){
      if(!controller.signal.aborted){
        showRequestError(failure);
        setChecking(true);
        // Reconcile the original request once. Reading its receipt cannot call a provider.
        try{await readReceipt(input.requestId);}
        catch(statusError){if(!life.current.signal.aborted)showRequestError(statusError,true);}
        finally{setChecking(false);}
      }
    }
    finally{
      if(aiController.current===controller){aiController.current=null;lock.current=false;setAiBusy(false);}
    }
  }
  async function send(item?:OutboxMessage){
    if(!thread||revoked)return;if(!item&&(!composerAttempt.current||composerAttempt.current.version!==editVersion.current))composerAttempt.current={version:editVersion.current,id:newRecordId()};const next=item??{submissionId:composerAttempt.current!.id,memberId:thread.me.id,text:draft,mentions:media.mentions,images:media.images.map(image=>image.data),author:thread.me.name,createdAt:new Date().toISOString(),state:'sending' as const};
    if(!next.text.trim()&&!next.images?.length||next.text.length>1000||next.memberId!==thread.me.id||sending.current.has(next.submissionId))return;
    const command=fuzlCommand(next.text,next.mentions);
    if(command&&(!command.question||commandInFlight.current||lock.current||requestIssue?.action==='check'))return;
    if(command){commandInFlight.current=true;setSendingCommand(true);}
    sending.current.add(next.submissionId);if(!item){onOutbox(old=>[...old,next]);onDraft('');onMedia(emptyChatDraft);}else onOutbox(old=>old.map(o=>o.submissionId===next.submissionId?{...o,state:'sending'}:o));setError('');
    let persisted=false;
    try{const saved=chatMessageSchema.parse(await client.call(`/threads/${id}/messages`,'POST',{submissionId:next.submissionId,text:next.text,...(next.images?.length?{images:next.images}:{}),...(next.mentions?.length?{mentions:next.mentions}:{})},life.current.signal));if(life.current.signal.aborted)return;setMessages(old=>reconcileMessages(old,[saved]));onOutbox(old=>remainingOutbox(old,[saved]));persisted=true;const latest=await refresh();
      if(command?.question){
        const input:ChatRequestInput={requestId:next.submissionId,kind:command.kind,question:command.question.slice(0,300),contentVersion:latest.contentVersion,sharedVersion:latest.sharedVersion,...(referenceDate?{referenceDate}:{})};
        if (command.kind === 'plan' && venueFlow) startVenuePlan(latest);
        else void requestReply(input);
      }

    }catch(e){if(!persisted)onOutbox(old=>old.map(o=>o.submissionId===next.submissionId?{...o,state:'failed'}:o));if(!life.current.signal.aborted)handleError(e);}finally{sending.current.delete(next.submissionId);if(command){commandInFlight.current=false;setSendingCommand(false);}}
  }
  async function checkReceipt(){
    const previous=pendingRequest.current;
    if(!previous||lock.current)return;
    lock.current=true;
    setChecking(true);
    setCopied(false);
    try{
      await readReceipt(previous.requestId);
    }catch(failure){if(!life.current.signal.aborted)showRequestError(failure,true);}
    finally{lock.current=false;setChecking(false);}
  }
  function retryReply(){
    const previous=pendingRequest.current;
    if(!previous||!localResult?.failure?.retryable||lock.current)return;
    const current=thread?.requests.find(request=>request.id===previous.requestId);
    if(!current||previous.contentVersion!==thread?.contentVersion||previous.sharedVersion!==thread.sharedVersion){
      setRequestIssue({text:'Chat or planning details changed. Review the current Plan and start a new request when ready.'});
      return;
    }
    void requestReply({...previous,requestId:newRecordId(),retryOf:previous.requestId});
  }
  function cancel(){
    const request=pendingRequest.current;
    aiController.current?.abort();
    aiController.current=null;
    setAiBusy(false);
    setPhase('pending');
    if(!request){lock.current=false;return;}
    void client.call(`/threads/${id}/requests/${request.requestId}/cancel`,'POST',{},life.current.signal)
      .then(()=>client.call(`/threads/${id}/requests/${request.requestId}`,'GET',undefined,life.current.signal))
      .then(raw=>{
        if(life.current.signal.aborted)return;
        const result=chatRequestResultSchema.parse(raw);
        if(result.id!==request.requestId)throw new Error('Unexpected request receipt');
        showReceipt(result);
        return hydrateReply().catch(handleError);
      })
      .catch(failure=>{if(!life.current.signal.aborted)showRequestError(failure,true);})
      .finally(()=>{lock.current=false;});
  }
  async function readSource(messageId:string){try{const value=chatMessageSchema.parse(await client.call(`/threads/${id}/messages/${messageId}`,'GET',undefined,life.current.signal));if(!life.current.signal.aborted)setSource(value);}catch(e){handleError(e);}}
  const goPlan=()=>{setTab('plan');requestAnimationFrame(()=>document.querySelector<HTMLElement>('.chat-plan-pane h2')?.focus());};
  const [revealRequestId,setRevealRequestId]=useState<string>();
  const latest=thread?.requests.find(r=>r.kind==='plan'&&r.state!=='failed'&&r.state!=='cancelled')??null;
  const latestPlanAttempt=thread?.requests.find(request=>request.kind==='plan');
  const planIssue=turn?.input.kind==='plan'&&requestIssue?requestIssue:latestPlanAttempt?.state==='failed'?{text:latestPlanAttempt.message,reference:latestPlanAttempt.failure?.reference}:undefined;
  if(!thread||revoked)return <section className="chat-access"><button className="quiet mobile-only" onClick={showList}>← Chats</button><h1>{revoked?'Conversation access ended':error?'Couldn’t open this chat':'Opening your outing…'}</h1><p role={error?'alert':'status'}>{error||(revoked?'Check the invitation with your organizer.':'Loading messages and plan…')}</p>{draft&&<label className="field">Your unsent draft<textarea value={draft} readOnly/></label>}{(revoked||error)&&<button onClick={()=>{setError('');setRevoked(false);setRound(n=>n+1);}}>Check access again</button>}</section>;
  const organizer=thread.me.role==='organizer';
  const roster=thread.members.filter(m=>m.active);
  const count=roster.length;
  const destination=thread.destination;
  const recordedTiming=proposalWindow(thread.sharedSummary);
  const recordedPreferences=thread.sharedSummary.facts.filter(fact=>fact.extraction?.scope!=='historical'&&fact.status!=='conflicting'&&fact.kind!=='schedule');
  const firmCount=recordedPreferences.filter(fact=>fact.strength==='firm').length;
  const flexibleCount=recordedPreferences.filter(fact=>fact.strength==='flexible').length;
  const metadata=destination&&'Outing destination: '+destination.label+'. Local times for this outing use '+destination.timeZone+'. Proposed times still need confirmation.';
  const accessReason=!thread.me.canAI?'Only people with planning access can make a plan.'
    :import.meta.env?.PROD&&thread.me.identity==='guest'?'Sign in with a permitted account to make a plan.'
    :thread.requests.some(r=>r.state==='pending'&&r.kind==='plan')?'Planning in progress…':'';
  const disabledReason=(requestIssue?.action==='check'?'Check the previous request before starting another.':accessReason)||(!older&&!(venueFlow&&(preference.trim()||thread.sharedSummary.facts.length))&&!messages.some(m=>m.kind==='person'&&!m.deleted&&!(m.sequence===1&&m.text===metadata)&&!!m.text?.trim()&&!fuzlCommand(m.text,m.mentions))?'Send an outing idea first.':'');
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
  return <div className={'chat-room tab-'+tab}>
    <div className="chat-room-body">
    <header className="chat-room-header">
      <button className="quiet mobile-only back-chats" aria-label="Conversation list" onClick={showList}>‹</button>
      <div className="chat-title"><h1 title={thread.title}>{thread.title}</h1>
        <div className="chat-title-meta"><div className="chat-roster-preview" aria-label="Current members">
          {roster.slice(0,3).map(member=><ChatAvatar key={member.id} id={member.id} name={member.name} client={client} path={avatarPath(id,member)}/>)}
        </div><p><span className={'signal '+connection} role="status" aria-label={demo?'Simulated connection':connection} title={demo?'Simulated connection':connection}/>
          {[count+(count===1?' person':' people'),thread.destination?.label,zoneName(thread.destination?.timeZone)].filter(Boolean).join(' · ')}</p></div>
      </div>
      {organizer&&<Actions label="Group actions">
        <button onClick={openInvite}>Manage conversation members</button>
        {client.token&&onOpenSession&&<button onClick={()=>{
          setTab('people');setPeopleSettings(true);setSavedGroupOpen(true);
          requestAnimationFrame(()=>{savedGroupPanel.current?.querySelector('summary')?.focus();});
        }}>Manage saved group</button>}
      </Actions>}
      {organizer&&tab!=='people'&&<button className="invite-shortcut" onClick={openInvite}><Icon name="users"/>Invite</button>}
    </header>
    <div className="chat-toolbar">
      <nav className="chat-tabs" aria-label="Conversation views">
        {(['chat','plan','people'] as const).map(view=><button key={view} aria-current={tab===view?'page':undefined} onClick={()=>setTab(view)}>{view[0].toUpperCase()+view.slice(1)}</button>)}
      </nav>
      {tab==='chat'&&<div className="chat-planning-actions">
        <button type="button" className="quiet chat-plan-settings-trigger" ref={settingsTrigger} popoverTarget={settingsId} aria-label="Plan settings and AI privacy">
          <span><span className="chat-settings-label">Options{preference.trim()&&<span className="chat-settings-dot" aria-label="Preference entered"/>}</span><small id="plan-disclosure" title={demo?undefined:'Making a plan sends recent eligible chat to Gemini'}>{demo?'Demo · no AI':'Chat → Gemini'}</small></span><Icon name="chevron"/>
        </button>
        <div id={settingsId} className="chat-planning-settings" popover="auto" ref={settings} onToggle={()=>{
          const node=settings.current,trigger=settingsTrigger.current;
          if(!node||!trigger||!node.matches(':popover-open'))return;
          const rect=trigger.getBoundingClientRect();
          node.style.left=Math.max(8,Math.min(rect.right-node.offsetWidth,window.innerWidth-node.offsetWidth-8))+'px';
          const top=Math.max(8,Math.min(rect.bottom+4,window.innerHeight-180));
          node.style.top=top+'px';
          node.style.maxHeight=(window.innerHeight-top-8)+'px';
        }}>
          <header><h2>Plan settings</h2><button type="button" className="quiet" aria-label="Close plan settings" onClick={()=>{settings.current?.hidePopover?.();settingsTrigger.current?.focus();}}><Icon name="close"/></button></header>
          {venueFlow&&thread.me.canAI&&<>
            <p className="note">{venueIntent?.area??destination?.label??'Choose an outing area'} · {recordedTiming.date&&recordedTiming.start ? `${recordedTiming.date} at ${localClock(recordedTiming.start)}` : 'Use chat timing or suggest a time today'} · {venueIntent?.category&&venueIntent.category!=='any'?venueIntent.category:'Open to ideas'}
              {firmCount>0&&` · ${firmCount} firm`}{flexibleCount>0&&` · ${flexibleCount} flexible`}</p>
            <label className="field">Any preferences? <small>Optional note · added to chat when you make a plan</small><input value={preference} maxLength={240} onChange={event=>setPreference(event.target.value)} disabled={aiBusy||sendingCommand}/></label>
            <button type="button" className="quiet" disabled={aiBusy||sendingCommand} onClick={()=>openRefine(venueIntent)}>Refine</button>
          </>}
          <label className="field">Conversation date · optional<input type="date" value={referenceDate} onChange={e=>setReferenceDate(e.target.value)}/></label>
          <details><summary>Privacy &amp; AI</summary>
            <p>{demo?'This demo is simulated. In a real chat, messages':'Messages'} are saved and visible to members who join later. Keep sensitive details out of chat.</p>
            <p>Make a plan or sending @Fuzl make a plan sends up to 40 recent eligible messages (6,000 characters) and the optional reference date to Google Gemini. The venue search sends only the area and filters to Geoapify. Personal travel estimates send your starting point to Geoapify with your permission. Unpaid Google content may be used for improvement and human review. Private session details stay out.</p>
            <p>Ask @Fuzl about recorded availability, preferences or budgets without AI. Imported chats and screenshots remain temporary.</p>
          </details>
        </div>
        <button type="button" className="chat-make" disabled={aiBusy||sendingCommand||!!disabledReason} aria-describedby={disabledReason&&!aiBusy&&!sendingCommand?'plan-disclosure plan-disabled-reason':'plan-disclosure'} onClick={()=>{settings.current?.hidePopover?.();void makePlan();}}><Logo size={22}/>Make a plan</button>
      </div>}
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
      <button className="quiet" onClick={()=>setError('')}>Dismiss</button>
    </div>}
    <section className="chat-conversation" aria-label="Conversation" hidden={tab!=='chat'}>
      {disabledReason&&!aiBusy&&!sendingCommand&&<p className="chat-plan-disabled" id="plan-disabled-reason" role="status">{disabledReason}</p>}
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
        <ChatTimeline activeRequest={turn?{id:turn.input.requestId,receipt:localResult,render:reply=><FuzlThinking
          startedAt={turn.startedAt} planning={turn.input.kind==='plan'} phase={phase} errorLabel={localResult?.state==='stale'?'Planning details changed.':requestIssue?.action==='check'?'Check request status to continue.':requestIssue?.action==='retry'?'Planning failed. Retry when ready.':'Planning stopped. Review the details below.'} madePlan={!!(localResult?.plan?.proposal || localResult?.plan?.venues?.kind === 'venues' && localResult.plan.venues.options.length)}
          recovery={<>
            {aiBusy&&<button className="quiet" onClick={cancel}>Cancel request</button>}
            {requestIssue&&<div className="chat-request-issue">
              {!dismissed&&<p>{requestIssue.text}</p>}
              {requestIssue.action==='check'&&<button disabled={checking} onClick={()=>void checkReceipt()}>{checking?'Checking…':'Check request status'}</button>}
              {!dismissed&&requestIssue.action==='retry'&&<button onClick={retryReply}>Retry</button>}
              {!dismissed&&<button className="quiet" onClick={()=>{if(requestIssue.action==='check')setDismissed(true);else{setRequestIssue(null);setTurn(null);}}}>Dismiss</button>}
              {!dismissed&&(requestIssue.reference||requestIssue.detail)&&<details><summary>Diagnostic details</summary>
                {requestIssue.detail&&<p>{requestIssue.detail}</p>}
                {requestIssue.reference&&<><code>{requestIssue.reference}</code>
                  <button className="quiet" onClick={()=>void navigator.clipboard?.writeText(requestIssue.reference!).then(()=>setCopied(true)).catch(()=>setCopied(false))}>{copied?'Copied':'Copy reference'}</button></>}
              </details>}
            </div>}
          </>}>{reply}</FuzlThinking>}:undefined} client={client} thread={thread} metadata={metadata} messages={messages} demo={demo} onDelete={removeMessage} onPlan={goPlan}
          onTime={requestId=>{if(latest?.id===requestId){setTab('plan');timeEditor.current?.();}}}
          onDraft={text=>{if(draft.trim()&&!window.confirm('Replace the current draft?'))return;editVersion.current++;onDraft(text.slice(0,1000));onMedia({...media,mentions:[]});composer.current?.focus();}}
          onImageAsk={!accessReason&&!aiBusy&&!sendingCommand?(messageId,attachmentId)=>setImagePrompt({messageId,attachmentId}):undefined}
          onAsk={person=>void makePlan('question','When is this person available?',person)} onSource={message=>void readSource(message)}/>
        {remainingOutbox(outbox,messages).map(item=><article className="chat-message is-mine is-optimistic" key={item.submissionId}>
          <div className="chat-bubble"><small role="status">{item.state==='sending'?(item.images?.length?'Uploading images…':'Sending…'):'Not sent'}</small>
            <p>{item.text}</p>{item.state==='failed'&&<><button onClick={()=>void send(item)}>Retry send</button><button className="quiet" onClick={()=>{if(window.confirm('Discard this unsent message?'))onOutbox(old=>old.filter(entry=>entry.submissionId!==item.submissionId));}}>Discard</button></>}</div></article>)}
      </div>
      {unread>0&&<button className="chat-new-messages" onClick={()=>{bottom.current=true;setUnread(0);if(scroll.current){scroll.current.scrollTop=scroll.current.scrollHeight;scrollTop.current=scroll.current.scrollTop;}}}>New messages ↓</button>}
      {imagePrompt&&tab==='chat'&&<aside className="chat-source" aria-label="Confirm image reading">
        <strong>Read the selected image?</strong>
        <p>This sends only the image you selected to Google Gemini. Google may review it and use it for improvement. Review its reading before using it.</p>
        <button className="primary" onClick={()=>{
          const imageId=imagePrompt.attachmentId;setImagePrompt(null);
          void requestReply({requestId:newRecordId(),kind:'question',question:'Read the selected image',
            contentVersion:thread.contentVersion,sharedVersion:thread.sharedVersion,imageId});
        }}>Read image with Gemini</button>
        <button className="quiet" onClick={()=>setImagePrompt(null)}>Cancel</button>
      </aside>}
      {source&&<aside className="chat-source"><strong>{source.author} · {new Date(source.createdAt).toLocaleString()}</strong>
        <blockquote>{source.deleted?'Source removed. Review the claim.':source.text}</blockquote>{!!source.attachments?.length&&<AttachmentList client={client} threadId={id} attachments={source.attachments}/>}<button onClick={()=>setSource(null)}>Close source</button></aside>}
      <ChatComposer thread={thread} client={client} input={composer} text={draft} media={media} busy={aiBusy||sendingCommand||requestIssue?.action==='check'}
        disabledReason={disabledReason} onChange={(text,files)=>{editVersion.current++;onDraft(text);onMedia(files);}} send={()=>void send()}/>
    </section>
    <section className="chat-plan-pane" hidden={tab!=='plan'}>
      {planIssue&&<div className="chat-plan-failure notice" role="status">
        <p>{planIssue.text}</p>
        {turn?.input.kind==='plan'&&requestIssue?.action==='check'&&<button disabled={checking} onClick={()=>void checkReceipt()}>Check previous request</button>}
        {turn?.input.kind==='plan'&&requestIssue?.action==='retry'&&<button disabled={aiBusy} onClick={retryReply}>Retry search</button>}
        <button className="quiet" onClick={()=>{setTab('chat');requestAnimationFrame(()=>composer.current?.focus());}}>View request in Chat</button>
        {planIssue.reference&&<details><summary>Error reference</summary><code>{planIssue.reference}</code></details>}
      </div>}
      <ChatPlanPanel revealRequestId={revealRequestId} onPeople={()=>setTab('people')} hasIssue={!!planIssue} active={active&&tab==='plan'} onSearch={thread.me.canAI&&venueFlow&&!aiBusy&&!disabledReason?()=>makePlan():undefined}
        onRefine={thread.me.canAI&&venueFlow&&!aiBusy?(value,time)=>{
          const initial=value??venueIntent;
          openRefine(initial&&time?{...initial,...time,end:null}:initial);
        }:undefined}
        onArea={choice=>{const comparison=latest?.plan?.venues;const query=comparison?.kind==='choose-area'?comparison.intent??pendingRequest.current?.venueIntent:undefined;if(query?.area)void findVenues({...query,resolutionId:choice});}}
        canResolve={latest?.plan?.venues?.kind==='choose-area'&&!!(latest.plan.venues.intent??turn?.input.venueIntent?.area)} loaded={owned?.data??null} loadError={owned?.error??''} onOpenSession={onOpenSession} timing={timeEditor} thread={thread} client={client} proposal={latest} onRefresh={async()=>{await refresh();}} demo={demo} onChat={()=>{setTab('chat');requestAnimationFrame(()=>composer.current?.focus());}}/>
    </section>
    <section className="chat-people" hidden={tab!=='people'}>
      <CrewPeople key={thread.id+':'+thread.me.id} thread={thread} client={client} active={active&&tab==='people'} invite={invite} onRefresh={async()=>{await refresh();}} onRemove={leave} demo={demo} saved={owned?.data??null} error={owned?.error??''} settingsOpen={peopleSettings} onSettings={setPeopleSettings} onInvite={openInvite} settings={<>
        {organizer&&client.token&&onOpenSession&&<details className="chat-saved-group" ref={savedGroupPanel}
          open={savedGroupOpen} onToggle={event=>setSavedGroupOpen(event.currentTarget.open)}>
          <summary>Manage saved group</summary>
          <SavedGroups token={client.token} active={tab==='people'&&savedGroupOpen} groupId={thread.groupId}
            onChange={()=>{onRenamed();void refresh().catch(handleError);}} onOpen={onOpenSession} onConversation={onGroupConversation}/>
        </details>}
        {organizer&&<details className="chat-rename"><summary>Rename this outing</summary>
          <input aria-label="Thread title" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
          <button onClick={()=>void client.call('/threads/'+id,'PUT',{title:name,version:thread.version},life.current.signal).then(refresh).then(onRenamed).catch(handleError)}>Save thread name</button>
        </details>}
      </>}/>
    </section>
    </div>
    <ChatRail id="chat-plan-so-far" side="right" label="Plan" open={showPlanPanel && tab!=='people' && (!venueFlow || tab!=='plan')} toggle={venueFlow && tab==='plan' ? undefined : togglePlanPanel}>
      <PlanSoFar thread={thread} latest={latest} onPlan={goPlan}/>
    </ChatRail>
    {venueFlow && <VenueSearchDialog key={venueEditor.revision} dialog={venueDialog} thread={thread} initial={venueEditor.initial} onlyArea={venueEditor.onlyArea} onSubmit={query=>void findVenues(query)} demo={demo}/>}
  </div>;
}
