import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { chatVenueResponseSchema, newRecordId, personalRouteResponseSchema, routeOriginSchema } from '@fuzl/planning';
import type { ChatTravelMode, PersonalRouteInput, RouteOrigin } from '@fuzl/planning';
import { ChatFailure } from './client';
import type { ChatClient } from './client';
import { currentStartingPoint, readStartingPoint, rememberStartingPoint } from './travel-origin';

type Status=ReturnType<typeof chatVenueResponseSchema.parse>;
export type TravelPhase='idle'|'locating'|'routing'|'checking';
export default function PersonalTravel({client,path,memberId,status,panel,onStatus,onDirty,dirty,onPhase}: {
  client:ChatClient;path:string;memberId:string;status?:Status;panel:RefObject<HTMLDetailsElement|null>;
  onStatus:(status:Status,fresh:boolean)=>void;onDirty:()=>void;
  onPhase?:(phase:TravelPhase)=>void;
  dirty:boolean;
}){
  const disclosureId=useId();
  const [saved,setSaved]=useState(()=>readStartingPoint(memberId));
  const [origin,setOrigin]=useState<RouteOrigin|null>(saved?.origin??null),[mode,setMode]=useState<ChatTravelMode>(saved?.mode??status?.routes.find(route=>route.memberId===memberId)?.mode??'drive');
  const [manualKind,setManualKind]=useState<'zip'|'area'>(saved?.origin.kind==='area'?'area':'zip');
  const [text,setText]=useState(saved?.origin&&saved.origin.kind!=='location'&&saved.origin.kind!=='address'?saved.origin.text:'');
  const [address,setAddress]=useState(saved?.origin.kind==='address'?saved.origin.text:'');
  const [originEdited,setOriginEdited]=useState(false);
  const [submittedMode,setSubmittedMode]=useState<ChatTravelMode>();
  const [remember,setRemember]=useState(!!saved),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [phase,setPhase]=useState<TravelPhase>('idle');
  useEffect(()=>{onPhase?.(phase);},[phase,onPhase]);
  const [reference,setReference]=useState<string>();
  const [choices,setChoices]=useState<{id:string;label:string}[]>([]),[uncertain,setUncertain]=useState(false);
  const attempt=useRef<PersonalRouteInput|null>(null),pending=useRef<AbortController|null>(null),generation=useRef(0);
  const locating=useRef(false),locationRequest=useRef<AbortController|null>(null);
  const manual=useRef<HTMLDetailsElement>(null),statusRead=useRef<AbortController|null>(null),allowedNow=useRef(false);
  // Membership/comparison define this work's lifetime. A refreshed access token
  // creates a new client object for the same person; it must not strand a GPS wait.
  useEffect(()=>()=>{generation.current++;locationRequest.current?.abort();pending.current?.abort();statusRead.current?.abort();},[memberId,path]);
  const own=status?.routes.find(route=>route.memberId===memberId);
  const terminal=status?.routeState?.state;
  const allowed=status?.canRoute??status?.canVote??false;
  useEffect(()=>{allowedNow.current=allowed;},[allowed]);
  function manualEntry(){panel.current?.setAttribute('open','');if(manual.current){manual.current.open=true;manual.current.querySelector<HTMLElement>(':scope > summary')?.focus();}}
  function explain(error:unknown,fallback:string){setReference(error instanceof ChatFailure?error.reference:undefined);setMessage(error instanceof Error?error.message:fallback);}
  function resultMessage(value:Status){
    if(value.routeState?.state==='pending')return 'Your route request is still being checked. Check status before starting another.';
    if(value.routeState?.state==='choose-origin')return 'Confirm your starting point before routes can be calculated. Open manual entry to choose the intended area.';
    if(value.routeState?.state==='unavailable')return 'Travel estimates are unavailable. Retry deliberately or change your starting point.';
    if(value.routeState?.state==='expired')return 'Your travel estimates expired. Refresh your starting point to calculate again.';
    if(value.routeState?.state==='ready'){
      const values=Object.values(value.routes.find(route=>route.memberId===memberId)?.minutes??{});
      return values.some(n=>n!==null)?'Your travel estimates are now on the venue cards.'+(values.some(n=>n===null)?' Some routes remain unavailable.':''):'No route was available for these options. Check the venue locations or try another starting point or mode.';
    }
    return 'No active travel estimate was found. Choose a starting point when you are ready.';
  }
  async function readStatus(){
    const controller=new AbortController(),version=generation.current;statusRead.current?.abort();statusRead.current=controller;
    const next=chatVenueResponseSchema.parse(await client.call(path+'/venues','GET',undefined,controller.signal));
    if(controller.signal.aborted||version!==generation.current)return null;
    const settled=next.routeState?.state!=='pending';
    setUncertain(!settled);onStatus(next,!!next.routes.find(route=>route.memberId===memberId)&&next.routeState?.state==='ready');
    return next;
  }
  async function calculate(value:RouteOrigin,resolutionId?:string,restoreFocus=false){
    if(pending.current)return;
    if(!allowedNow.current){setMessage(status?.routeUnavailableReason??'Refresh the comparison status before calculating travel. Your plan is unchanged.');return;}
    restoreFocus=restoreFocus||!!panel.current?.contains(document.activeElement);
    const controller=new AbortController();pending.current=controller;setBusy(true);setPhase('routing');setReference(undefined);setMessage('Starting point received. Calculating your travel…');onDirty();
    const input=resolutionId&&attempt.current?{...attempt.current,resolutionId}:{submissionId:newRecordId(),previousId:status?.routeState?.id??null,origin:value,mode};
    attempt.current=input;setSubmittedMode(input.mode);setOrigin(value);setOriginEdited(false);rememberStartingPoint(memberId,value,mode,remember);setSaved(remember?{origin:value,mode}:null);
    try{
      const response=personalRouteResponseSchema.parse(await client.call(path+'/routes','POST',input,controller.signal));
      if(controller.signal.aborted)return;
      if('kind' in response){setChoices(response.choices);setMessage('Confirm your starting point. These matches are visible only to you.');manualEntry();await readStatus();}
      else{setChoices([]);setUncertain(response.routeState?.state==='pending');setMessage(resultMessage(response));onStatus(response,response.routeState?.state==='ready'&&!!response.routes.find(route=>route.memberId===memberId));
        if(response.routeState?.state==='ready'&&panel.current){
          if(panel.current.contains(document.activeElement)||panel.current.parentElement?.querySelector('.chat-location-action')===document.activeElement||restoreFocus&&document.activeElement===document.body)panel.current.querySelector<HTMLElement>(':scope > summary')?.focus();
          panel.current.removeAttribute('open');
        }
      }
    }catch(error){
      if(!controller.signal.aborted){
        explain(error,'Travel is unavailable. Your plan is unchanged.');
        try{const next=await readStatus();if(next&&next.routeState?.id!==input.submissionId)onDirty();}
        catch{setUncertain(true);setMessage('Could not confirm the route request. Check its status before calculating again.');}
      }
    }finally{if(pending.current===controller){pending.current=null;setBusy(false);setPhase('idle');}}
  }
  async function locate(){
    if(busy||locating.current||pending.current||!allowed||uncertain)return;
    if(!window.isSecureContext){setMessage('Location needs HTTPS or the local app on this Mac. Enter a starting point manually.');manualEntry();return;}
    const restoreFocus=panel.current?.parentElement?.querySelector('.chat-location-action')===document.activeElement;
    locating.current=true;
    const controller=new AbortController();locationRequest.current=controller;
    const version=++generation.current;setBusy(true);setPhase('locating');setReference(undefined);setMessage('Finding your starting point… Permission alone does not provide a location.');
    try{
      const value=await currentStartingPoint(window.navigator.geolocation,controller.signal);
      if(version!==generation.current)return;
      setBusy(false);setChoices([]);if(manual.current)manual.current.open=false;await calculate(value,undefined,restoreFocus);
    }catch(error){if(version===generation.current){explain(error,'Location is unavailable. Enter it manually.');manualEntry();setBusy(false);}}
    finally{if(version===generation.current){locating.current=false;locationRequest.current=null;setPhase('idle');}}
  }
  async function clear(){
    if(busy)return;
    const id=status?.routeState?.id;if(!id){setOrigin(null);setMessage('Starting point cleared. Choose a location when you are ready.');setReference(undefined);onDirty();return;}
    setBusy(true);setMessage('');
    try{const next=chatVenueResponseSchema.parse(await client.call(path+'/routes','DELETE',{id}));onStatus(next,false);setOrigin(null);setChoices([]);setUncertain(false);setMessage('Starting point cleared. Choose a location when you are ready.');setReference(undefined);onDirty();}
    catch(error){explain(error,'Could not clear the previous route. Check status.');}
    finally{setBusy(false);}
  }
  const edit=()=>{setChoices([]);onDirty();};
  const editOrigin=()=>{setOriginEdited(true);edit();};
  const previousMode=own?.mode??submittedMode??saved?.mode;
  const feedback=(terminal==='pending'||terminal==='expired')&&!busy?resultMessage(status!):message||(terminal?resultMessage(status!):!allowed?status?.routeUnavailableReason??'Checking whether travel is available for these options. Your plan is unchanged.':'');
  return <div className="chat-travel-setup" data-ready={!!own&&!dirty} data-travel-phase={phase}>
    <div className="chat-travel-topline"><button type="button" className="primary chat-location-action" aria-describedby={disclosureId} disabled={busy||!allowed||uncertain||terminal==='pending'} onClick={()=>void locate()}>{phase==='locating'?'Finding your location…':phase==='routing'?'Calculating travel…':origin?.kind==='location'?'Refresh current location':'Use my current location'}</button>
      <button type="button" className="quiet" disabled={busy} onClick={manualEntry}>Enter starting point manually</button></div>
    <p className="chat-route-disclosure" id={disclosureId}>Your start goes to Geoapify for routing, never to Gemini or other members.</p>
    <div className="chat-travel-feedback" aria-live="polite" aria-atomic="true"><p role="status">{feedback}</p>{reference&&<small>Error reference: {reference}</small>}</div>
    {status?.routeNotice&&<p className="note">{status.routeNotice}</p>}
    <div className="chat-travel-recovery">
      {!allowed&&<button disabled={busy} onClick={()=>{setBusy(true);setPhase('checking');void readStatus().catch(()=>setMessage('Could not refresh comparison status. Reconnect and try again; no route was requested.')).finally(()=>{setBusy(false);setPhase('idle');});}}>Refresh travel status</button>}
      {(uncertain||terminal==='pending'||terminal==='choose-origin'&&!choices.length)&&<button disabled={busy} onClick={()=>{setBusy(true);setPhase('checking');setMessage('Checking your existing travel request; no new route is being calculated…');void readStatus().then(next=>{if(next)setMessage(resultMessage(next));}).catch(()=>setMessage('Status unavailable. Check again before calculating; your plan is unchanged.')).finally(()=>{setBusy(false);setPhase('idle');});}}>Check travel request status</button>}
      {origin&&(terminal==='unavailable'||terminal==='expired')&&<button disabled={busy||uncertain||!allowed} onClick={()=>void calculate(origin)}>Retry travel estimate</button>}
      {(origin||status?.routeState)&&<button className="quiet" disabled={busy} onClick={()=>void clear()}>Change starting point</button>}
    </div>
    <details className="chat-route-options" ref={panel}>
    <summary>{own&&!dirty?`Your start · ${{drive:'Driving',walk:'Walking',bicycle:'Cycling'}[own.mode??'drive']} · Change`:'Where are you starting from?'}</summary>
    <p className="note">Approximate locations give approximate one-way times, without live traffic.</p>
    <label className="field">Travel mode<select value={mode} disabled={busy} onChange={event=>{setMode(event.target.value as ChatTravelMode);edit();}}><option value="drive">Driving</option><option value="walk">Walking</option><option value="bicycle">Cycling</option></select></label>
    {origin&&!originEdited&&previousMode&&mode!==previousMode&&<button disabled={busy||!allowed||uncertain||terminal==='pending'} onClick={()=>void calculate(origin)}>Recalculate from this starting point</button>}
    {dirty&&<p className="note">Changes apply when you estimate again. Previous numbers are hidden here until recalculated.</p>}
    <p className="note">One snapshot, after you click. Your intended departure point may be somewhere else.</p>
    {origin?.kind==='location'&&<p className="note">Device accuracy: about {Math.round(origin.accuracy)} m. {origin.accuracy>250?'This location is approximate. Manual entry is available below.':''}</p>}
    <details ref={manual}><summary>Enter a ZIP, neighborhood or address</summary>
      <form onSubmit={event=>{
        event.preventDefault();const value=routeOriginSchema.safeParse(address.trim()?{kind:'address',text:address}:{kind:manualKind,text});
        if(!value.success){setMessage(manualKind==='zip'?'Enter all five ZIP digits, or choose neighborhood.':'Add a starting point with its city and state.');return;}
        void calculate(value.data);
      }}>
        <label className="field">Starting area type<select value={manualKind} disabled={busy} onChange={event=>{setManualKind(event.target.value as 'zip'|'area');editOrigin();}}><option value="zip">ZIP code</option><option value="area">Neighborhood or city</option></select></label>
        <label className="field">{manualKind==='zip'?'Starting ZIP':'Neighborhood and city/state'}<input value={text} disabled={busy} inputMode={manualKind==='zip'?'numeric':'text'} maxLength={manualKind==='zip'?5:200} autoComplete="off" placeholder={manualKind==='zip'?'02108':'Back Bay, Boston, MA'} onChange={event=>{setText(event.target.value);editOrigin();}}/></label>
        <label className="field">Exact address · optional<input value={address} disabled={busy} maxLength={200} autoComplete="off" placeholder="For a more specific departure point" onChange={event=>{setAddress(event.target.value);editOrigin();}}/></label>
        <button disabled={busy||!allowed||uncertain||terminal==='pending'}>Estimate from this starting point</button>
      </form>
    </details>
    {!!choices.length&&<div role="group" aria-label="Choose your private starting point">{choices.map(choice=><button key={choice.id} disabled={busy} onClick={()=>origin&&void calculate(origin,choice.id)}>{choice.label}</button>)}</div>}
    <label className="check-label"><input type="checkbox" checked={remember} onChange={event=>{setRemember(event.target.checked);if(origin){rememberStartingPoint(memberId,origin,mode,event.target.checked);setSaved(event.target.checked?{origin,mode}:null);}}}/>Remember this starting point in this tab</label>
    {saved&&<button className="quiet" onClick={()=>{rememberStartingPoint(memberId,saved.origin,saved.mode,false);setSaved(null);setRemember(false);setMessage('Remembered starting point removed from this tab.');}}>Forget remembered starting point</button>}
    {own?.id&&<label className="check-label"><input type="checkbox" checked={own.shared??false} disabled={busy||dirty} onChange={event=>{
      setBusy(true);void client.call(path+'/routes/sharing','PUT',{id:own.id,shared:event.target.checked}).then(raw=>onStatus(chatVenueResponseSchema.parse(raw),true)).catch(()=>setMessage('Could not change sharing. Check status and try deliberately.')).finally(()=>setBusy(false));
    }}/>Share my estimated travel minutes with this chat</label>}
    <p className="note">Remembering and sharing are separate choices. Your starting address and coordinates are never shared. Estimates expire after 15 minutes.</p>
  </details></div>;
}
