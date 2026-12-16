import SplitCost from './SplitCost';
import {useId,useState,useRef} from 'react';
import type {ChatMention,ChatThread} from '@fuzl/planning';
import {chatImageLimit,newRecordId} from '@fuzl/planning';
import type {ChatClient} from './client';
import Icon from '../ui/Icon';
import MentionOptions,{mentionOptions} from './MentionOptions';
import {activeMention,fuzlCommand,moveMentions} from './mentions';
import {imageData} from './ChatImages';

export interface ChatDraftImage {key:string;fileType:string;data:string}
export interface ChatDraftMedia {images:ChatDraftImage[];mentions:ChatMention[]}
export const emptyChatDraft:ChatDraftMedia={images:[],mentions:[]};

export default function ChatComposer({thread,client,input,text,media,busy,disabledReason,onChange,send}:{
  thread:ChatThread;client:ChatClient;input:React.RefObject<HTMLTextAreaElement|null>;
  text:string;media:ChatDraftMedia;busy:boolean;disabledReason:string;
  onChange:(text:string,media:ChatDraftMedia)=>void;send:()=>void;
}){
  const id=useId(),files=useRef<HTMLInputElement>(null), reading=useRef(false);
  const latest=useRef({text,media});
  const [query,setQuery]=useState<ReturnType<typeof activeMention>>(null),[index,setIndex]=useState(0);
  const [notice,setNotice]=useState(''),[loading,setLoading]=useState(false);
  const command=fuzlCommand(text,media.mentions);
  const blocked=!!disabledReason&&command?.kind==='plan'||!!command&&busy;
  const canSend=!!(text.trim()||media.images.length)&&!blocked&&!!(!command||command.question)&&!loading;
  function change(next:string,nextMedia:ChatDraftMedia){
    latest.current={text:next,media:nextMedia};
    onChange(next,nextMedia);
  }
  async function attach(selected:File[]){
    if(reading.current||!selected.length)return;
    latest.current={text,media};
    if(selected.length+media.images.length>chatImageLimit){setNotice('Choose up to two images per message.');return;}
    reading.current=true;setLoading(true);setNotice('');
    try{
      const images=await Promise.all(selected.map(async file=>({key:newRecordId(),fileType:file.type,data:await imageData(file)})));
      change(latest.current.text,{...latest.current.media,images:[...latest.current.media.images,...images]});
    }catch(error){setNotice(error instanceof Error?error.message:'Image could not be read.');}
    finally{reading.current=false;setLoading(false);}
  }
  function replace(start:number,end:number,addition:string,memberId?:string){
    const next=text.slice(0,start)+addition+text.slice(end);
    if(next.length>1000){setNotice('The draft has reached its character limit.');return;}
    const mentions=moveMentions(media.mentions,text,next);
    if(memberId)mentions.push({memberId,start,end:start+addition.trimEnd().length});
    change(next,{...media,mentions:mentions.sort((a,b)=>a.start-b.start)});
    setQuery(null);setNotice('');
    requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(start+addition.length,start+addition.length);});
  }
  function choose(i:number){
    if(!query)return;
    const chosen=mentionOptions(thread,query.query)[i];
    if(!chosen)return;
    replace(query.start,query.end,chosen.id?'@'+chosen.name+' ':'@Fuzl any ideas?',chosen.id??undefined);
  }
  function openMention(){
    const at=input.current?.selectionStart??text.length;
    const gap=at>0&&!/\s/.test(text[at-1])?' ':'';
    const next=text.slice(0,at)+gap+'@'+text.slice(at);
    change(next,{...media,mentions:moveMentions(media.mentions,text,next)});
    setQuery({start:at+gap.length,end:at+gap.length+1,query:''});setIndex(0);
    requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(at+gap.length+1,at+gap.length+1);});
  }
  return <div className="chat-compose-area"
    onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();}}
    onDrop={event=>{if(event.dataTransfer.files.length){event.preventDefault();void attach([...event.dataTransfer.files]);}}}>
    <div className="chat-quick-actions" aria-label="Draft a request">
      {(!disabledReason?[['@Fuzl any ideas?','@Fuzl any ideas?'],['Suggest a spot','@Fuzl suggest a spot']]:[])
        .concat([['Find a time','@Fuzl when is the group available?']]).map(([label,body])=>
          <button key={label} type="button" className="quiet" onClick={()=>{if(!text.trim()||window.confirm('Replace the current draft?'))replace(0,text.length,body);}}>{label}</button>)}
      <SplitCost onDraft={message=>{if(!text.trim()||window.confirm('Replace the current draft?'))replace(0,text.length,message);}}/>
    </div>
    {(loading||notice||command&&!command.question||command?.kind==='plan')&&
      <p className="chat-compose-status" role="status">{loading?'Preparing images…':notice||(!command?.question?'Add a question for Fuzl.':disabledReason||'Sending this request shares eligible chat messages with Gemini.')}</p>}
    {media.images.length>0&&<ul className="chat-attachment-tray" aria-label="Images ready to send">
      {media.images.map((image,i)=><li key={image.key}>
        <img src={`data:${image.fileType};base64,${image.data}`} alt={`Selected image ${i+1}`}/>
        <button type="button" className="quiet" aria-label={`Remove selected image ${i+1}`}
          onClick={()=>change(text,{...media,images:media.images.filter(other=>other.key!==image.key)})}><Icon name="close"/></button>
      </li>)}
    </ul>}
    <form className="chat-composer" onSubmit={event=>{event.preventDefault();if(canSend){setQuery(null);send();}}}>
      {query&&<MentionOptions id={id} thread={thread} client={client} query={query.query} index={index} select={choose}/>}
      <button type="button" className="quiet ask-chat" aria-label="Mention someone" aria-expanded={!!query} aria-controls={query?id:undefined} onClick={openMention}>@</button>
      <button type="button" className="quiet chat-attach" aria-label="Attach images" disabled={media.images.length>=chatImageLimit} onClick={()=>files.current?.click()}><Icon name="image"/></button>
      <input ref={files} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
        onChange={event=>{const selected=[...(event.currentTarget.files??[])];event.currentTarget.value='';void attach(selected);}}/>
      <label className="sr-only" htmlFor="chat-message-input">Message the group</label>
      <textarea id="chat-message-input" ref={input} value={text} maxLength={1000} placeholder="Message the group…" rows={1}
        aria-controls={query?id:undefined} aria-activedescendant={query?id+'-'+index:undefined}
        onPaste={event=>{const images=[...event.clipboardData.files].filter(file=>file.type.startsWith('image/'));if(images.length){event.preventDefault();void attach(images);}}}
        onBlur={event=>{if(!event.relatedTarget?.closest('.chat-mentions,.ask-chat'))setQuery(null);}}
        onChange={event=>{
          const next=event.target.value;
          const mentions=moveMentions(media.mentions,text,next);
          const caret=event.target.selectionStart;
          const match=activeMention(next,caret);
          setQuery(match&&!fuzlCommand(next,mentions)?.question&&!mentions.some(mention=>mention.start===match.start)?match:null);setIndex(0);
          change(next,{...media,mentions});
        }}
        onKeyDown={event=>{
          if(event.nativeEvent.isComposing||event.keyCode===229)return;
          if(query){
            const results=mentionOptions(thread,query.query);
            if(event.key==='ArrowDown'||event.key==='ArrowUp'){
              event.preventDefault();setIndex((index+(event.key==='ArrowDown'?1:results.length-1))%results.length);return;
            }
            if(event.key==='Escape'){event.preventDefault();setQuery(null);return;}
            if(event.key==='Enter'&&!event.shiftKey&&index>0){event.preventDefault();choose(index);return;}
            if(event.key==='Enter'&&!event.shiftKey&&!command?.question){event.preventDefault();choose(index);return;}
          }
          if(event.key!=='Enter'||event.shiftKey||window.matchMedia('(pointer: coarse)').matches&&!event.metaKey&&!event.ctrlKey)return;
          event.preventDefault();if(canSend){setQuery(null);send();}
        }}/>
      <button className="primary" aria-label="Send" disabled={!canSend}><span>Send</span><Icon name="arrow"/></button>
    </form>
  </div>;
}
