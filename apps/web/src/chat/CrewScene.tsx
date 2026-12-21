import {useEffect,useId,useRef,useState} from 'react';
import type {ChatMember,ChatThread} from '@fuzl/planning';
import type {ChatClient} from './client';
import CrewSeat from './CrewSeat';
import {CREW_COLORS,CREW_MOTION,personAccent} from './crew-presentation';
import {crewBurst} from './crew-motion';
export default function CrewScene({thread,client,selected,onSelect,onInvite,active}:{thread:ChatThread;client:ChatClient;selected:string;onSelect:(member:ChatMember)=>void;onInvite:()=>void;active:boolean}){
 const id=useId().replaceAll(':',''),root=useRef<HTMLDivElement>(null),cleanup=useRef<()=>void>(()=>{}),fire=useRef<Animation|null>(null),arrivalTimers=useRef<ReturnType<typeof setTimeout>[]>([]);
 const seen=useRef(new Set(thread.members.filter(m=>m.active).map(m=>m.id))),[arrivals,setArrivals]=useState<string[]>([]),[announcement,setAnnouncement]=useState(''),[expanded,setExpanded]=useState(false),[ambient,setAmbient]=useState(false);
 useEffect(()=>{const node=root.current;let visible=false;const update=()=>setAmbient(visible&&active&&!document.hidden);const observer=new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);update();},{threshold:.1});if(node)observer.observe(node);document.addEventListener('visibilitychange',update);return()=>{observer.disconnect();document.removeEventListener('visibilitychange',update);};},[active]);
 useEffect(()=>{const joined=thread.members.filter(m=>m.active&&!seen.current.has(m.id));seen.current=new Set(thread.members.filter(m=>m.active).map(m=>m.id));if(!joined.length||!active)return;arrivalTimers.current.forEach(clearTimeout);const timer=setTimeout(()=>{setArrivals(joined.map(m=>m.id));setAnnouncement(joined.map(m=>m.name).join(', ')+' joined the crew.');},0);const end=setTimeout(()=>{setArrivals([]);setAnnouncement('');},1500);arrivalTimers.current=[timer,end];},[thread.members,active]);
 useEffect(()=>()=>{cleanup.current();fire.current?.cancel();arrivalTimers.current.forEach(clearTimeout);},[]);
 const visible=expanded?thread.members:thread.members.slice(0,6);
 function select(member:ChatMember,node:HTMLButtonElement){cleanup.current();fire.current?.cancel();onSelect(member);cleanup.current=crewBurst(node,personAccent(member.id));
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&typeof node.animate==='function'){const avatar=node.querySelector<HTMLElement>('.crew-seat-avatar');const hop=avatar?.animate([{transform:'translateY(0) scale(1)'},{transform:'translateY(-8px) scale(.94,1.08)',offset:.42},{transform:'translateY(0) scale(1.06,.96)',offset:.76},{transform:'none'}],{duration:CREW_MOTION.burst,easing:CREW_MOTION.ease});void hop?.finished.catch(()=>{});
   const flame=root.current?.querySelector<SVGGElement>('.crew-fire-lean');if(flame){fire.current=flame.animate([{transform:'rotate(0deg)',filter:'brightness(1)'},{transform:`rotate(${visible.findIndex(m=>m.id===member.id)<3?-5:5}deg)`,filter:'brightness(1.15)',offset:.45},{transform:'rotate(0deg)',filter:'brightness(1)'}],{duration:CREW_MOTION.fire});void fire.current.finished.catch(()=>{});}}
 }
 return <section className="crew-scene-card" aria-labelledby={'crew-title-'+id} data-ambient={ambient} onKeyDown={event=>{
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;const seats=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-seat]')],at=seats.indexOf(document.activeElement as HTMLButtonElement);if(at<0)return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?seats.length-1:(at+(['ArrowLeft','ArrowUp'].includes(event.key)?-1:1)+seats.length)%seats.length;seats[next]?.focus();
  }}>
  <div className="crew-scene" ref={root} data-ambient={ambient} data-count={Math.min(visible.length,6)}>
   <header><h2 id={'crew-title-'+id}>The crew</h2><p>Gather around.</p></header>
   <svg className="crew-landscape" viewBox="0 0 720 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id={id+'sky'} x2="0" y2="1"><stop stopColor={CREW_COLORS.sky}/><stop offset="1" stopColor="#3a2633"/></linearGradient><radialGradient id={id+'ground'}><stop stopColor="#df7d334a"/><stop offset="1" stopColor="#df7d3300"/></radialGradient><linearGradient id={id+'fire'} x2="0" y2="1"><stop stopColor={CREW_COLORS.yellow}/><stop offset=".5" stopColor={CREW_COLORS.orange}/><stop offset="1" stopColor={CREW_COLORS.red}/></linearGradient></defs>
    <path fill={`url(#${id}sky)`} d="M0 0H720V560H0z"/>
    <g fill="#e8d9b1" opacity=".65">{[[88,85],[205,50],[306,125],[462,57],[560,150],[648,215],[179,196],[388,190],[45,248],[260,237]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%3===0?1.8:1.1}/>)}</g>
    <path fill="#f5ead1" d="M620 66a31 31 0 1 0 24 51a30 30 0 0 1-24-51z"/>
    <path fill="#29232e" d="M0 355Q130 282 280 345T720 314V560H0z"/><path fill="#241d26" d="M0 401Q158 350 350 402T720 376V560H0z"/><path fill="#1b1b20" d="M0 465Q200 393 420 455T720 420V560H0z"/>
    <g fill="#171b1c" opacity=".7"><path d="M0 560Q65 370 40 290L52 284Q83 384 20 560zM720 560Q674 365 694 286L682 278Q647 395 698 560z"/><path d="M44 295Q-12 254-27 308Q9 282 44 295Q4 209-28 241Q10 242 44 295Q71 232 121 258Q78 263 44 295Q100 274 125 309Q82 291 44 295M689 288Q626 240 599 277Q643 264 689 288Q658 205 615 234Q656 235 689 288Q722 229 758 265Q719 257 689 288z"/></g>
    <ellipse cx="360" cy="433" rx="205" ry="100" fill={`url(#${id}ground)`}/>
    <g className="crew-fire" style={{transformOrigin:'360px 435px'}}>
     <path stroke="#5c3523" strokeWidth="12" strokeLinecap="round" d="m327 440 69-9m-67-5 64 17"/>
     <g className="crew-fire-lean" style={{transformOrigin:'360px 437px'}}><g className="crew-flame"><path fill={`url(#${id}fire)`} d="M359 341c-6 28-35 46-32 69s47 32 61 9c16-26-13-45-29-78z"/><path fill="#ffd257" d="M361 382c-6 16-18 27-15 39s23 13 26 0c3-12-6-23-11-39z"/></g><g className="crew-embers" fill="#ffc866"><circle cx="345" cy="338" r="2"/><circle cx="365" cy="314" r="1.4"/><circle cx="377" cy="351" r="1.5"/><circle cx="357" cy="289" r="1"/></g></g>
    </g>
   </svg>
   {arrivals.length>0&&<p className="crew-arrival-toast" aria-hidden="true">{announcement}</p>}
   <div className="crew-seats">{visible.slice(0,6).map((member,index)=><CrewSeat key={member.id} member={member} thread={thread} client={client} index={index} selected={selected===member.id} onSelect={select} arrival={arrivals.includes(member.id)}/>)}
    <button type="button" data-seat className="crew-invite-seat" onClick={onInvite} aria-label="Invite people to the crew"><span>+</span><strong>Invite</strong><small>Room for your people</small></button>
   </div>
  </div>
  {thread.members.length>6&&<div className="crew-bench"><button aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'Show fewer':`+${thread.members.length-6} more`}</button>{expanded&&visible.slice(6).map((member,index)=><CrewSeat key={member.id} member={member} thread={thread} client={client} index={index+6} selected={selected===member.id} onSelect={select} arrival={arrivals.includes(member.id)}/>)}</div>}
  <p className="crew-rsvp-note">Joining the chat isn’t an RSVP. Votes and RSVPs live in the Plan tab.</p>
  <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
 </section>;
}
