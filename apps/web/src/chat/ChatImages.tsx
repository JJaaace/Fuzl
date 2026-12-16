import {useEffect,useRef,useState} from 'react';
import type {ChatAttachment} from '@fuzl/planning';
import {chatImageBytes} from '@fuzl/planning';
import type {ChatClient} from './client';

export function imageData(file:File,limit=chatImageBytes):Promise<string>{
  return new Promise((resolve,reject)=>{
    if(file.size>limit||!['image/png','image/jpeg','image/webp'].includes(file.type)){
      reject(new Error('Choose a smaller PNG, JPEG or WebP image.'));return;
    }
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('This image could not be read.'));
    reader.readAsDataURL(file);
  });
}

export function ChatAsset({client,path,alt='',width,height,thumbnail=false}:{
  client:ChatClient;path:string;alt?:string;width?:number;height?:number;thumbnail?:boolean;
}){
  const [url,setUrl]=useState(''),[failed,setFailed]=useState(false);
  const host=useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    const controller=new AbortController();
    let objectUrl:string|undefined, observer:IntersectionObserver|undefined;
    const request=()=>{
      observer?.disconnect();
      void client.image?.(path,controller.signal).then(blob=>{
        if(controller.signal.aborted)return;
        objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
      }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    };
    if(host.current&&typeof IntersectionObserver!=='undefined'){
      observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))request();},{rootMargin:'80px'});
      observer.observe(host.current);
    }else request();
    return()=>{observer?.disconnect();controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[client,path]);
  return <span className={thumbnail?'chat-attachment-asset':'chat-image-asset'} ref={host} style={thumbnail&&width&&height?{aspectRatio:`${width} / ${height}`}:undefined}>
    {url&&!failed?<img src={url} alt={alt} width={width} height={height} onError={()=>setFailed(true)}/>:thumbnail?<small>{failed?'Image unavailable':'Loading image…'}</small>:null}
  </span>;
}

export function AttachmentList({client,threadId,attachments,onAsk}:{client:ChatClient;threadId:string;attachments:ChatAttachment[];onAsk?:(id:string)=>void}){
  const [selected,setSelected]=useState<ChatAttachment|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  function open(attachment:ChatAttachment){setSelected(attachment);dialog.current?.showModal();}
  const path=(id:string)=>`/threads/${threadId}/attachments/${id}`;
  return <div className="chat-attachments">
    {attachments.map((attachment,index)=><div key={attachment.id}>
      <button className="chat-attachment" type="button" aria-label={`Open image ${index+1}`} onClick={()=>open(attachment)}>
        <ChatAsset client={client} path={path(attachment.id)} alt={`Chat image ${index+1}`} width={attachment.width} height={attachment.height} thumbnail/>
      </button>
      {onAsk&&<button className="quiet" onClick={()=>onAsk(attachment.id)}>Ask Fuzl about this</button>}
    </div>)}
    <dialog ref={dialog} className="chat-image-dialog" aria-label="Conversation image" onClose={()=>setSelected(null)}>
      <button type="button" className="quiet" onClick={()=>dialog.current?.close()}>Close image</button>
      {selected&&<ChatAsset client={client} path={path(selected.id)} alt="Shared conversation image" width={selected.width} height={selected.height} thumbnail/>}
    </dialog>
  </div>;
}
