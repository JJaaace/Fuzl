import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import PlanIntro,{introSeen,markIntroSeen} from './PlanIntro';
import OasisScene from './OasisScene';

export default function PlanExperience({optionsKey,active,children}:{optionsKey?:string;active:boolean;children:ReactNode}){
  const [intro,setIntro]=useState<string|null>(null),[reveal,setReveal]=useState(false);
  const root=useRef<HTMLDivElement>(null),seen=useRef(new Set<string>()),focusAfter=useRef(false),revealTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  function focusHeading(){requestAnimationFrame(()=>{const pane=root.current?.closest<HTMLElement>('.chat-plan-pane');if(pane)pane.scrollTop=0;const target=root.current?.querySelector<HTMLElement>('.chat-venue-compare[data-confirmed=false] h2')??root.current?.querySelector<HTMLElement>('.oasis-empty-state h2, .chat-empty h2, h2');target?.focus({preventScroll:true});});}
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      if(!active||!optionsKey){setIntro(null);return;}
      if(!optionsKey||seen.current.has(optionsKey)||introSeen(optionsKey))return;
      seen.current.add(optionsKey);markIntroSeen(optionsKey);
      if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)setIntro(optionsKey);
      else focusHeading();
    });
    return()=>cancelAnimationFrame(frame);
  },[active,optionsKey]);
  useEffect(()=>{if(!intro&&active&&focusAfter.current){focusAfter.current=false;focusHeading();}},[intro,active]);
  useEffect(()=>()=>clearTimeout(revealTimer.current),[]);
  function finish(){focusAfter.current=true;setIntro(null);setReveal(false);clearTimeout(revealTimer.current);}
  function arrive(){setReveal(true);clearTimeout(revealTimer.current);revealTimer.current=setTimeout(()=>setReveal(false),800);}
  return <div className="plan-oasis" ref={root} data-intro={Boolean(intro)&&active} data-reveal={reveal}>
    <div className="plan-oasis-art"><OasisScene/></div>
    {optionsKey&&<div className="plan-view-menu"><details><summary aria-label="Plan view options">•••</summary><button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)focusHeading();else setIntro(optionsKey);}}>Replay intro</button></details></div>}
    <div className="plan-oasis-content">{children}</div>
    {intro&&active&&<PlanIntro key={intro} onFinish={finish} onReveal={arrive}/>}
    <span className="sr-only" role="status" aria-live="polite">{optionsKey&&!intro&&active?'Your plan is ready':''}</span>
  </div>;
}

export function PlanSkeleton(){return <div className="plan-loading" role="status" aria-label="Making a plan"><p><span aria-hidden="true">✦</span> Finding your next move…</p><div aria-hidden="true">{[0,1,2].map(i=><div className="plan-skeleton-card" key={i}><span/><i/><i/><i/></div>)}</div></div>;}
