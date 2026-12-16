import type { ChatMember,ChatThread } from '@fuzl/planning';
import type { ChatClient } from './client';
import { ChatAvatar } from './ChatDetails';

export function avatarPath(threadId:string, member:ChatMember|undefined){
  return member?.avatar ? `/threads/${threadId}/members/${member.id}/avatar/${member.avatar}` : undefined;
}
export function mentionOptions(thread:ChatThread,query:string){
  return [
    { id:null,name:'Fuzl' },
    ...thread.members.filter(member=>member.active&&member.name.toLowerCase().includes(query)),
  ];
}
export default function MentionOptions({thread,client,query,index,select,id}:{
  thread:ChatThread;client:ChatClient;query:string;index:number;select:(index:number)=>void;id:string;
}){
  return <div id={id} className="chat-mentions" role="listbox" aria-label="Mention a person or Fuzl">
    {mentionOptions(thread,query).map((option,i)=>{
      const duplicate=option.id&&thread.members.filter(member=>member.active&&member.name===option.name).length>1;
      return <button key={option.id??'fuzl'} type="button" id={id+'-'+i} role="option" aria-selected={i===index}
        onMouseDown={event=>event.preventDefault()} onClick={()=>select(i)}>
        <ChatAvatar id={option.id} name={option.name} client={client} path={avatarPath(thread.id,thread.members.find(member=>member.id===option.id))}/>
        <span>{option.name} {duplicate&&<small>· Member {thread.members.findIndex(member=>member.id===option.id)+1}</small>}</span>
      </button>;
    })}
  </div>;
}
