import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { chatVenueResponseSchema, newRecordId, personalRouteResponseSchema, routeOriginSchema } from '@fuzl/planning';
import type { ChatTravelMode, PersonalRouteInput, RouteOrigin } from '@fuzl/planning';
import type { ChatClient } from './client';
import { currentStartingPoint, readStartingPoint, rememberStartingPoint } from './travel-origin';

type Status=ReturnType<typeof chatVenueResponseSchema.parse>;
export default function PersonalTravel({client,path,memberId,status,panel,onStatus,onDirty,dirty}: {
  client:ChatClient;path:string;memberId:string;status?:Status;panel:RefObject<HTMLDetailsElement|null>;
  onStatus:(status:Status,fresh:boolean)=>void;onDirty:()=>void;
  dirty:boolean;
}){
  const [saved,setSaved]=useState(()=>readStartingPoint(memberId));
  const [origin,setOrigin]=useState<RouteOrigin|null>(saved?.origin??null),[mode,setMode]=useState<ChatTravelMode>(saved?.mode??status?.routes.find(route=>route.memberId===memberId)?.mode??'drive');
  const [manualKind,setManualKind]=useState<'zip'|'area'>(saved?.origin.kind==='area'?'area':'zip');
  const [text,setText]=useState(saved?.origin&&saved.origin.kind!=='location'&&saved.origin.kind!=='address'?saved.origin.text:'');
  const [address,setAddress]=useState(saved?.origin.kind==='address'?saved.origin.text:'');
  const [remember,setRemember]=useState(!!saved),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [choices,setChoices]=useState<{id:string;label:string}[]>([]),[uncertain,setUncertain]=useState(false);
  const attempt=useRef<PersonalRouteInput|null>(null),pending=useRef<AbortController|null>(null),generation=useRef(0);
  const locating=useRef(false);
  const manual=useRef<HTMLDetailsElement>(null);
  useEffect(()=>()=>{generation.current++;pending.current?.abort();},[client,path]);
  const own=status?.routes.find(route=>route.memberId===memberId);
  const terminal=status?.routeState?.state;
  const allowed=status?.canRoute??status?.canVote??false;
  async function readStatus(){
    const next=chatVenueResponseSchema.parse(await client.call(path+'/venues'));
    const settled=next.routeState?.state!=='pending';
    setUncertain(!settled);onStatus(next,!!next.routes.find(route=>route.memberId===memberId)&&next.routeState?.state==='ready');
    return next;
  }
  async function calculate(value:RouteOrigin,resolutionId?:string,restoreFocus=false){
    if(pending.current||!allowed)return;
    restoreFocus=restoreFocus||!!panel.current?.contains(document.activeElement);
    const controller=new AbortController();pending.current=controller;setBusy(true);setMessage('');onDirty();
    const input=resolutionId&&attempt.current?{...attempt.current,resolutionId}:{submissionId:newRecordId(),previousId:status?.routeState?.id??null,origin:value,mode};
    attempt.current=input;setOrigin(value);rememberStartingPoint(memberId,value,mode,remember);setSaved(remember?{origin:value,mode}:null);
    try{
      const response=personalRouteResponseSchema.parse(await client.call(path+'/routes','POST',input,controller.signal));
      if(controller.signal.aborted)return;
      if('kind' in response){setChoices(response.choices);setMessage('Confirm your starting point. These matches are visible only to you.');await readStatus();}
      else{setChoices([]);setUncertain(response.routeState?.state==='pending');onStatus(response,response.routeState?.state==='ready');
        if(response.routeState?.state==='ready'&&panel.current){
          if(panel.current.contains(document.activeElement)||panel.current.parentElement?.querySelector('.chat-location-action')===document.activeElement||restoreFocus&&document.activeElement===document.body)panel.current.querySelector<HTMLElement>(':scope > summary')?.focus();
          panel.current.removeAttribute('open');
        }
      }
    }catch(error){
      if(!controller.signal.aborted){
        setMessage(error instanceof Error?error.message:'Travel is unavailable. Your plan is unchanged.');
        try{const next=await readStatus();if(next.routeState?.id!==input.submissionId)onDirty();}
        catch{setUncertain(true);setMessage('Could not confirm the route request. Check its status before calculating again.');}
      }
    }finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
  }
  async function locate(){
    if(busy||locating.current||pending.current||!allowed||uncertain)return;
    if(!window.isSecureContext){setMessage('Location needs HTTPS or the local app on this Mac. Enter a starting point manually.');if(manual.current)manual.current.open=true;return;}
    const restoreFocus=panel.current?.parentElement?.querySelector('.chat-location-action')===document.activeElement;
    locating.current=true;
    const version=++generation.current;setBusy(true);setMessage('Finding your starting point…');
    try{
      const value=await currentStartingPoint(window.navigator.geolocation);
      if(version!==generation.current)return;
      setBusy(false);setChoices([]);if(manual.current)manual.current.open=false;await calculate(value,undefined,restoreFocus);
    }catch(error){if(version===generation.current){setMessage(error instanceof Error?error.message:'Location is unavailable. Enter it manually.');if(manual.current)manual.current.open=true;setBusy(false);}}
    finally{locating.current=false;}
  }
  async function clear(){
    if(busy)return;
    const id=status?.routeState?.id;if(!id){setOrigin(null);onDirty();return;}
    setBusy(true);setMessage('');
    try{const next=chatVenueResponseSchema.parse(await client.call(path+'/routes','DELETE',{id}));onStatus(next,false);setOrigin(null);setChoices([]);setUncertain(false);onDirty();}
    catch(error){setMessage(error instanceof Error?error.message:'Could not clear the previous route. Check status.');}
    finally{setBusy(false);}
  }
  const edit=()=>{setChoices([]);onDirty();};
  return <div className="chat-travel-setup" data-ready={!!own&&!dirty}>
    <button type="button" className="primary chat-location-action" disabled={busy||!allowed||uncertain||terminal==='pending'} onClick={()=>void locate()}>{busy?'Checking your starting point…':origin?.kind==='location'?'Refresh current location':'Use my current location'}</button>
    <details className="chat-route-options" ref={panel}>
    <summary>{own&&!dirty?`Your start · ${{drive:'Driving',walk:'Walking',bicycle:'Cycling'}[own.mode??'drive']} · Change`:'Where are you starting from?'}</summary>
    <p className="note">Approximate locations give approximate one-way times, without live traffic.</p>
    <label className="field">Travel mode<select value={mode} disabled={busy} onChange={event=>{setMode(event.target.value as ChatTravelMode);edit();}}><option value="drive">Driving</option><option value="walk">Walking</option><option value="bicycle">Cycling</option></select></label>
    {dirty&&<p className="note">Changes apply when you estimate again. Previous numbers are hidden here until recalculated.</p>}
    <p className="note">One snapshot, after you click. Your intended departure point may be somewhere else.</p>
    {origin?.kind==='location'&&<p className="note">Device accuracy: about {Math.round(origin.accuracy)} m. {origin.accuracy>250?'This location is approximate. Manual entry is available below.':''}</p>}
    <details ref={manual}><summary>Enter a ZIP, neighborhood or address</summary>
      <form onSubmit={event=>{
        event.preventDefault();const value=routeOriginSchema.safeParse(address.trim()?{kind:'address',text:address}:{kind:manualKind,text});
        if(!value.success){setMessage(manualKind==='zip'?'Enter all five ZIP digits, or choose neighborhood.':'Add a starting point with its city and state.');return;}
        void calculate(value.data);
      }}>
        <label className="field">Starting area type<select value={manualKind} disabled={busy} onChange={event=>{setManualKind(event.target.value as 'zip'|'area');edit();}}><option value="zip">ZIP code</option><option value="area">Neighborhood or city</option></select></label>
        <label className="field">{manualKind==='zip'?'Starting ZIP':'Neighborhood and city/state'}<input value={text} disabled={busy} inputMode={manualKind==='zip'?'numeric':'text'} maxLength={manualKind==='zip'?5:200} autoComplete="off" placeholder={manualKind==='zip'?'02108':'Back Bay, Boston, MA'} onChange={event=>{setText(event.target.value);edit();}}/></label>
        <label className="field">Exact address · optional<input value={address} disabled={busy} maxLength={200} autoComplete="off" placeholder="For a more specific departure point" onChange={event=>{setAddress(event.target.value);edit();}}/></label>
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
    {terminal==='pending'&&<p role="status">The original route request is still being checked.</p>}
    {(uncertain||terminal==='pending')&&<button disabled={busy} onClick={()=>{void readStatus().catch(()=>setMessage('Status unavailable. Your plan is unchanged.'));}}>Check travel request status</button>}
    {origin&&(terminal==='unavailable'||terminal==='expired')&&<button disabled={busy||uncertain} onClick={()=>void calculate(origin)}>Retry travel estimate</button>}
    {(origin||status?.routeState)&&<button className="quiet" disabled={busy} onClick={()=>void clear()}>Change starting point</button>}
    {!allowed&&<p className="note">Travel can be calculated for a current comparison or the current confirmed plan after signing in.</p>}
    {message&&<p role="status">{message}</p>}
  </details><p className="chat-route-disclosure">Your start goes to Geoapify for routing, never to Gemini or other members.</p></div>;
}
