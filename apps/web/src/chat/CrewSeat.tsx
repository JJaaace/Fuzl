import {useEffect,useRef} from 'react';
import {crewBurst} from './crew-motion';
import type {CSSProperties} from 'react';
import type {ChatMember,ChatThread} from '@fuzl/planning';
import {ChatAvatar} from './ChatDetails';
import {avatarPath} from './MentionOptions';
import type {ChatClient} from './client';
import {CREW_MOTION,crewStatus,personAccent} from './crew-presentation';
export default function CrewSeat({member,thread,client,index,selected,onSelect,arrival=false}:{member:ChatMember;thread:ChatThread;client:ChatClient;index:number;selected:boolean;onSelect:(member:ChatMember,node:HTMLButtonElement)=>void;arrival?:boolean}){
 const status=crewStatus(thread,member),you=thread.me.id===member.id,button=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(arrival&&button.current)return crewBurst(button.current,personAccent(member.id));},[arrival,member.id]);
 return <button ref={button} type="button" className="crew-seat" data-seat data-status={status.kind} data-you={you} data-arrival={arrival} aria-pressed={selected}
  aria-label={`${member.name}${you?', you':''}, ${member.role==='organizer'?'Organizer, ':''}${status.label}, ${member.identity==='guest'?'Browser guest':'Signed-in account'}`}
  style={{'--person-accent':personAccent(member.id),'--seat-delay':`${Math.min(index,6)*CREW_MOTION.stagger}ms`,'--seat-index':index} as CSSProperties}
  onClick={event=>onSelect(member,event.currentTarget)}>
  <span className="crew-seat-avatar"><ChatAvatar id={member.id} name={member.name} client={client} path={avatarPath(thread.id,member)}/>{member.role==='organizer'&&<span className="crew-organizer-star" aria-hidden="true">✦</span>}</span>
  <span className="crew-seat-name">{member.name}{you&&<small> · You</small>}</span>
  <span className="crew-seat-status">{member.role==='organizer'&&member.active?'Organizer':status.kind==='ended'?'Access ended':status.label==='Availability unknown'?'Time unknown':status.label==='Tentative availability'?'Tentative':status.label==='Availability shared'?'Time shared':status.label}</span>
  <span className="crew-seat-kind">{member.identity==='guest'?'Browser guest':'Signed-in account'}</span>
 </button>;
}
