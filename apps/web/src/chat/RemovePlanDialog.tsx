import {useId,useLayoutEffect,useRef} from 'react';
import Logo from '../ui/Logo';

export default function RemovePlanDialog({busy,error,onConfirm,onCancel}:{busy:boolean;error:string;onConfirm:()=>void;onCancel:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),keep=useRef<HTMLButtonElement>(null),title=useId();
  useLayoutEffect(()=>{const previous=document.activeElement,node=dialog.current!;node.showModal();keep.current?.focus();return()=>{node.close();if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};},[]);
  return <dialog className="fuzl-dialog remove-plan-dialog" ref={dialog} aria-labelledby={title} onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
    <div className="dialog-body"><Logo size={40}/><h2 id={title}>Remove the current plan?</h2>
      <p>Everyone will see that there is no current plan. Your chat, members, availability, preferences and previous plan record stay.</p>
      <p className="note">This does not cancel any booking or change a separately published RSVP page.</p>
      {error&&<p role="alert">{error}</p>}
      <div className="dialog-actions"><button ref={keep} disabled={busy} onClick={onCancel}>Keep current plan</button><button className="primary" disabled={busy} onClick={onConfirm}>{busy?'Removing…':'Remove current plan'}</button></div>
    </div>
  </dialog>;
}
