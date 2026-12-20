import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import OasisScene from './OasisScene';
import Logo from '../ui/Logo';

export const PLAN_INTRO={duration:3300,focus:600,zoom:1300,reveal:2300,ease:'cubic-bezier(.65,0,.2,1)',seenPrefix:'fuzl-plan-intro:',colors:['#FF4D3D','#FF8A2B','#FFD23F']} as const;
const introStyles={'--intro-duration':`${PLAN_INTRO.duration}ms`,'--intro-focus':`${PLAN_INTRO.zoom}ms`,'--intro-glint':`${PLAN_INTRO.zoom+500}ms`} as CSSProperties;
export function introSeen(key:string){try{return sessionStorage.getItem(PLAN_INTRO.seenPrefix+key)==='1';}catch{return false;}}
export function markIntroSeen(key:string){try{sessionStorage.setItem(PLAN_INTRO.seenPrefix+key,'1');}catch{/* Storage denied: the mounted controller still remembers. */}}

// The controls/live announcement are outside the aria-hidden decorative SVG.
// This owns only presentation: never fetches, applies or rewrites a proposal.
export default function PlanIntro({onFinish,onReveal}:{onFinish:()=>void;onReveal:()=>void}){
  const stage=useRef<HTMLDivElement>(null),overlay=useRef<HTMLDivElement>(null),skip=useRef<HTMLButtonElement>(null);
  const finish=useRef(onFinish),reveal=useRef(onReveal);useEffect(()=>{finish.current=onFinish;reveal.current=onReveal;},[onFinish,onReveal]);
  const id=useId().replaceAll(':',''),[ready,setReady]=useState(false);
  useEffect(()=>{
    const root=document.getElementById('root'),wasInert=root?.inert,overflow=document.body.style.overflow;
    if(root)root.inert=true;document.body.style.overflow='hidden';skip.current?.focus();
    const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const end=()=>finish.current(),escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();end();}};
    const visibility=()=>{if(document.hidden)end();};
    document.addEventListener('keydown',escape);document.addEventListener('visibilitychange',visibility);media?.addEventListener('change',end);window.addEventListener('resize',end);
    const box=stage.current!.getBoundingClientRect(),lens={x:box.left+box.width*.3125,y:box.top+box.height*.6};
    const scale=Math.max(window.innerWidth,window.innerHeight)/Math.max(1,box.width*.31)*1.6;
    const animations:Animation[]=[];
    if(stage.current?.animate){
      animations.push(stage.current.animate([
        {transform:'translateY(24px) rotate(-2deg)',opacity:0,offset:0,easing:'ease-out'},
        {transform:'translateY(0) rotate(.6deg)',opacity:1,offset:.18},
        {transform:'translateY(0) rotate(0)',opacity:1,offset:PLAN_INTRO.zoom/PLAN_INTRO.duration,easing:PLAN_INTRO.ease},
        {transform:`translate(${window.innerWidth/2-lens.x}px,${window.innerHeight/2-lens.y}px) scale(${scale})`,opacity:1,offset:.73},
        {transform:`translate(${window.innerWidth/2-lens.x}px,${window.innerHeight/2-lens.y}px) scale(${scale*1.04})`,opacity:1,offset:1},
      ],{duration:PLAN_INTRO.duration,easing:'linear',fill:'forwards'}));
      animations.push(overlay.current!.animate([{opacity:1,offset:0},{opacity:1,offset:.72},{opacity:0,offset:1}],{duration:PLAN_INTRO.duration,fill:'forwards'}));
      // Skip/unmount intentionally cancels WAAPI work; its finished promise rejects.
      animations.forEach(animation=>{void animation.finished.catch(()=>{});});
    }
    const announce=setTimeout(()=>setReady(true),PLAN_INTRO.focus),arrive=setTimeout(()=>reveal.current(),PLAN_INTRO.reveal),timer=setTimeout(end,PLAN_INTRO.duration);
    return()=>{clearTimeout(timer);clearTimeout(announce);clearTimeout(arrive);animations.forEach(a=>a.cancel());document.body.style.overflow=overflow;if(root)root.inert=wasInert??false;document.removeEventListener('keydown',escape);document.removeEventListener('visibilitychange',visibility);media?.removeEventListener('change',end);window.removeEventListener('resize',end);};
  },[]);
  return createPortal(<div className="plan-intro" ref={overlay} style={introStyles} data-testid="plan-intro">
    <div className="plan-intro-stage" ref={stage} aria-hidden="true">
      <svg viewBox="0 0 960 600" focusable="false">
        <defs><linearGradient id={`${id}-rim`}><stop stopColor={PLAN_INTRO.colors[0]}/><stop offset=".5" stopColor={PLAN_INTRO.colors[1]}/><stop offset="1" stopColor={PLAN_INTRO.colors[2]}/></linearGradient><linearGradient id={`${id}-barrel`}><stop stopColor="#49343d"/><stop offset=".6" stopColor="#241d2a"/><stop offset="1" stopColor="#17141d"/></linearGradient>
          <clipPath id={`${id}-left`}><circle cx="300" cy="360" r="141"/></clipPath><clipPath id={`${id}-right`}><circle cx="660" cy="360" r="141"/></clipPath></defs>
        <g className="plan-binocular-shell">
          <path d="M226 112Q92 6 41 62M734 112Q857 7 921 54" fill="none" stroke="#5a4339" strokeWidth="17" strokeLinecap="round"/>
          <path d="M226 112Q92 6 41 62M734 112Q857 7 921 54" fill="none" stroke="#d2ab78" strokeWidth="2" strokeDasharray="6 8"/>
          <rect x="213" y="89" width="176" height="84" rx="30" fill="#201923"/><rect x="573" y="89" width="176" height="84" rx="30" fill="#201923"/>
          <ellipse cx="300" cy="113" rx="71" ry="10" fill={`url(#${id}-rim)`}/><ellipse cx="660" cy="113" rx="71" ry="10" fill={`url(#${id}-rim)`}/>
          <rect x="424" y="230" width="112" height="232" rx="47" fill="#211922" stroke="#15121a" strokeWidth="9"/>
          <path d="M143 228Q143 150 222 147H367Q454 155 453 240V388Q450 515 329 523H256Q140 516 143 402Z" fill={`url(#${id}-barrel)`} stroke="#18131c" strokeWidth="10"/>
          <path d="M507 228Q507 150 586 147H731Q818 155 817 240V388Q814 515 693 523H620Q504 516 507 402Z" fill={`url(#${id}-barrel)`} stroke="#18131c" strokeWidth="10"/>
          <path d="M156 257H441M520 257H805" stroke={`url(#${id}-rim)`} strokeWidth="9"/>
          <circle cx="480" cy="285" r="42" fill={`url(#${id}-rim)`} stroke="#16131b" strokeWidth="7"/>
          <g transform="translate(455 259)"><foreignObject width="50" height="50"><Logo size={50}/></foreignObject></g>
        </g>
        <circle cx="300" cy="360" r="160" fill="#18141e" stroke={`url(#${id}-rim)`} strokeWidth="16"/>
        <circle cx="660" cy="360" r="160" fill="#18141e" stroke={`url(#${id}-rim)`} strokeWidth="16"/>
        <g clipPath={`url(#${id}-left)`} className="plan-lens-scene"><svg x="157" y="217" width="286" height="286" viewBox="0 0 1200 760" preserveAspectRatio="xMinYMid slice"><OasisScene quiet/></svg></g>
        <g clipPath={`url(#${id}-right)`} className="plan-lens-scene"><svg x="517" y="217" width="286" height="286" viewBox="0 0 1200 760" preserveAspectRatio="xMaxYMid slice"><OasisScene quiet/></svg></g>
        <g className="plan-lens-glint" fill="none" stroke="#fff3d4" strokeWidth="10" strokeLinecap="round"><path d="M188 303Q219 248 268 242"/><path d="M548 303Q579 248 628 242"/></g>
      </svg>
      <p className="plan-intro-caption">Your plan is ready</p>
    </div>
    <button ref={skip} className="plan-intro-skip" onClick={()=>finish.current()}>Skip <span aria-hidden="true">→</span></button>
    <span className="sr-only" role="status" aria-live="polite">{ready?'Your plan is ready':''}</span>
  </div>,document.body);
}
