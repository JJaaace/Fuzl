import {useEffect,useRef,useState} from 'react';
import qrcode from 'qrcode-generator';
import {CREW_MOTION} from './crew-presentation';
import {crewBurst} from './crew-motion';
export default function CrewInviteCard({url,demo,onError}:{url:string;demo:boolean;onError:(message:string)=>void}){
 const [copied,setCopied]=useState(false),[qr,setQr]=useState(false),[sharing,setSharing]=useState(false);
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),burst=useRef<()=>void>(()=>{});
 useEffect(()=>()=>{clearTimeout(timer.current);burst.current();},[url]);
 const code=qr&&!demo?(()=>{try{const value=qrcode(0,'M');value.addData(url,'Byte');value.make();return value;}catch{return null;}})():null;
 return <div className="crew-invite-link"><label className="field">Invitation link · keep it private<input readOnly value={url} onFocus={event=>event.target.select()}/></label>
  {demo&&<p className="note">Simulated invitation. Copy, share and QR work with a real link after explicit creation.</p>}
  <div className="crew-invite-actions"><button type="button" className="primary" data-copied={copied} disabled={demo} onClick={async event=>{const node=event.currentTarget;try{await navigator.clipboard.writeText(url);setCopied(true);burst.current();burst.current=crewBurst(node,'#FFD23F',5);clearTimeout(timer.current);timer.current=setTimeout(()=>setCopied(false),CREW_MOTION.copy);}catch{onError('Select the private link and copy it manually.');}}}>{copied?'✓ Copied':'Copy link'}</button>
   <button type="button" disabled={demo||sharing} onClick={async()=>{if(!navigator.share){onError('Sharing is unavailable in this browser. Copy the private link instead.');return;}setSharing(true);try{await navigator.share({title:'Join our Fuzl chat',url});}catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))onError('Could not share. Copy the private link instead.');}finally{setSharing(false);}}}>Share</button>
   <button type="button" disabled={demo} aria-expanded={qr} onClick={()=>setQr(value=>!value)}>{qr?'Hide QR':'Show QR'}</button>
  </div>
  {qr&&<div className="crew-qr">{code?<svg role="img" aria-label="QR code for this private chat invitation" viewBox={`0 0 ${code.getModuleCount()+8} ${code.getModuleCount()+8}`} shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${code.getModuleCount()+8}v${code.getModuleCount()+8}H0z`}/><path fill="#151515" d={Array.from({length:code.getModuleCount()},(_,row)=>Array.from({length:code.getModuleCount()},(_,column)=>code.isDark(row,column)?`M${column+4} ${row+4}h1v1h-1z`:'').join('')).join('')}/></svg>:<p>QR unavailable. Use the copyable link above.</p>}<p className="note">Anyone with this code can use the invitation. Generated on this device; no external QR service.</p></div>}
  <span className="sr-only" role="status">{copied?'Invitation link copied':''}</span>
 </div>;
}
