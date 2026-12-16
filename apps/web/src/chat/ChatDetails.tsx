import {ChatAsset} from './ChatImages';
import type {ChatClient} from './client';
import { useId,useRef } from 'react';
import type { ReactNode } from 'react';
import { personAccent } from '../planning/peoplePresentation';
import Logo from '../ui/Logo';

export function Avatar({id,name,client,path}:{id:string|null; name:string;client?:ChatClient;path?:string}){
  return <span className="chat-avatar" aria-hidden="true" style={id?{background:personAccent(id)}:undefined}>
    {client&&path&&<ChatAsset key={path} client={client} path={path}/>}
    {id?name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase():<Logo size={28}/>}
  </span>;
}

export function Actions({label,children}:{label:string;children:ReactNode}){
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const pop=useRef<HTMLDivElement>(null);
  // Native popovers escape the timeline's clipping and provide light dismissal.
  function place(){
    const node=pop.current,button=trigger.current;
    if(!node||!button||!node.matches(':popover-open'))return;
    const rect=button.getBoundingClientRect();

    node.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-node.offsetWidth-8))+'px';
    node.style.top=(rect.bottom+node.offsetHeight>window.innerHeight?rect.top-node.offsetHeight:rect.bottom)+'px';
    node.querySelector('button')?.focus({preventScroll:true});
  }
  return <div className="chat-menu">
    <button type="button" className="quiet" aria-label={label} ref={trigger} popoverTarget={id}>•••</button>
    <div id={id} popover="auto" ref={pop} onToggle={place} onKeyDown={event=>{
      if(event.key==='Escape'){pop.current?.hidePopover();trigger.current?.focus();}
    }} onClick={()=>{pop.current?.hidePopover();trigger.current?.focus();}}>{children}</div>
  </div>;
}

export function zoneName(zone?:string){
  const names:Record<string,string>={'America/Chicago':'Central Time','America/New_York':'Eastern Time','America/Denver':'Mountain Time','America/Los_Angeles':'Pacific Time'};
  return zone ? names[zone]??new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'longGeneric'}).formatToParts(new Date()).find(part=>part.type==='timeZoneName')?.value : null;
}
export function localClock(value:string){
  return new Date('2000-01-01T'+value+':00Z').toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'UTC'});
}
