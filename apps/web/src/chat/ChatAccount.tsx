import {useEffect,useRef,useState} from 'react';
import type {ChatProfile} from '@fuzl/planning';
import {avatarBytes,chatProfileSchema} from '@fuzl/planning';
import type {ChatClient} from './client';
import {ChatAsset,imageData} from './ChatImages';

export default function ChatAccount({client,logout,onSave}:{client:ChatClient;logout:()=>void;onSave:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),pending=useRef<AbortController|null>(null);
  const [profile,setProfile]=useState<ChatProfile|null>(null),[name,setName]=useState('');
  const [replacement,setReplacement]=useState<{data:string;type:string}|null|undefined>();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function open(){
    const controller=new AbortController();
    pending.current?.abort();pending.current=controller;
    setBusy(true);setError('');setProfile(null);setName('');setReplacement(undefined);
    dialog.current?.showModal();
    try {
      const value=await client.call('/profile','GET',undefined,controller.signal);
      if(controller.signal.aborted)return;
      const parsed=value===null?null:chatProfileSchema.parse(value);
      setProfile(parsed);setName(parsed?.name??'');
    }catch{if(!controller.signal.aborted)setError('Could not load your profile. Close and retry.');}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  async function save(){
    const controller=pending.current;
    if(busy||!controller||!name.trim())return;
    setBusy(true);setError('');
    try{
      await client.call('/profile','PUT',{name:name.trim(),...(replacement===undefined?{}:{image:replacement?.data??null})},controller.signal);
      if(controller.signal.aborted)return;
      onSave();dialog.current?.close();
    }catch(failure){if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Could not save your profile.');}
    finally{setBusy(false);}
  }
  return <>
    <details className="chat-account"><summary>Account</summary><div>
      <button type="button" className="quiet" onClick={()=>void open()}>Edit profile</button>
      <button type="button" className="quiet" onClick={logout}>Sign out</button>
    </div></details>
    <dialog className="chat-profile-dialog" ref={dialog} aria-labelledby="chat-profile-title" onClose={()=>pending.current?.abort()}>
      <form onSubmit={event=>{event.preventDefault();void save();}}>
        <h2 id="chat-profile-title">Edit profile</h2>
        <p>Your current chat members can see your name and picture.</p>
        <div className="chat-avatar profile-preview">
          {replacement?<img src={`data:${replacement.type};base64,${replacement.data}`} alt="New picture preview"/>
            :replacement!==null&&profile?.avatar?<ChatAsset key={profile.avatar} client={client} path="/profile/picture" alt="Current picture"/>:null}
          {name.trim().slice(0,1).toUpperCase()||'•'}
        </div>
        <label className="field">Display name<input required maxLength={60} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
        <label className="field">Profile picture · optional<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{
          const file=event.currentTarget.files?.[0];event.currentTarget.value='';
          if(!file)return;
          setBusy(true);setError('');
          void imageData(file,avatarBytes).then(data=>setReplacement({type:file.type,data})).catch(failure=>setError(failure.message)).finally(()=>setBusy(false));
        }}/></label>
        {(profile?.avatar||replacement)&&replacement!==null&&<button className="quiet" type="button" onClick={()=>setReplacement(null)}>Remove picture</button>}
        {error&&<p role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy||!name.trim()}>{busy?'Working…':'Save profile'}</button>
          <button className="quiet" type="button" onClick={()=>dialog.current?.close()}>Close</button>
        </div>
      </form>
    </dialog>
  </>;
}
