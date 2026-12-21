import {useEffect,useId,useRef} from 'react';
import type {ReactNode} from 'react';
import {CREW_MOTION} from './crew-presentation';
export default function CrewSettingsDrawer({open,onClose,children}:{open:boolean;onClose:()=>void;children:ReactNode}){
 const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null),previous=useRef<Element|null>(null),animation=useRef<Animation|null>(null),id=useId();
 useEffect(()=>{const node=dialog.current!;if(open&&!node.open){previous.current=document.activeElement;node.showModal();close.current?.focus();const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;animation.current=node.animate?.(reduced?[{opacity:0},{opacity:1}]:[{transform:'translateX(100%)',opacity:.6},{transform:'translateX(0)',opacity:1}],{duration:reduced?100:250,easing:CREW_MOTION.ease})??null;void animation.current?.finished.catch(()=>{});}else if(!open&&node.open)node.close();},[open]);
 useEffect(()=>()=>{animation.current?.cancel();dialog.current?.close();},[]);
 async function dismiss(){const node=dialog.current;if(!node)return;animation.current?.cancel();const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;const exit=node.animate?.(reduced?[{opacity:1},{opacity:0}]:[{transform:'translateX(0)',opacity:1},{transform:'translateX(100%)',opacity:0}],{duration:reduced?100:220,easing:CREW_MOTION.ease});try{await exit?.finished;}catch{return;}node.close();onClose();if(previous.current instanceof HTMLElement&&previous.current.isConnected)previous.current.focus();}
 return <dialog ref={dialog} className="crew-settings-drawer" aria-labelledby={id} onCancel={event=>{event.preventDefault();void dismiss();}} onClick={event=>{if(event.target===event.currentTarget)void dismiss();}}>
  <div className="crew-drawer-inner"><header><h2 id={id}>Group settings</h2><button type="button" ref={close} className="quiet" aria-label="Close group settings" onClick={()=>void dismiss()}>✕</button></header>{children}</div>
 </dialog>;
}
