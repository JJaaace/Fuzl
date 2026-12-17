import {useEffect,useRef,useState} from 'react';
import type {SavedSession} from '@fuzl/planning';
import App from '../App';
import ChatProfileProvider from '../accounts/ChatProfileProvider';
import ChatEntry from '../chat/ChatEntry';
import {useAccount} from '../accounts/AccountProvider';
import {SiteNavigationProvider,useSiteNavigation} from './SiteNavigation';
import {captureChatEntry,chatInvitationSlot,hasChatInvitation} from '../chat/entry';
function Screens({inviteToken,invalidInvite,onInvitationDone}:{inviteToken:string|null;invalidInvite:boolean;onInvitationDone:()=>void}){
  const site=useSiteNavigation()!;
  const openSessionRef=useRef<((saved:SavedSession,focusOuting?:boolean)=>void)|null>(null);
  const [chatOpened,setChatOpened]=useState(site.destination==='conversations');
  // A deliberate navigation mounts Chat once; switching screens then keeps each
  // owner's in-memory draft/session alive. Account epochs reset the whole tree.
  if(site.destination==='conversations'&&!chatOpened)setChatOpened(true);
  return <><div hidden={site.destination==='conversations'}><App openSessionRef={openSessionRef}/></div>{chatOpened&&<div hidden={site.destination!=='conversations'}><ChatEntry inviteToken={inviteToken} invalidInvite={invalidInvite} onInvitationDone={onInvitationDone} onOpenSession={(saved,focusOuting)=>openSessionRef.current?.(saved,focusOuting)}/></div>}</>;
}
export default function SiteWorkspace({inviteToken,invalidInvite=false}:{inviteToken:string|null;invalidInvite?:boolean}){
  const {privacyEpoch}=useAccount();
  const [entry,setEntry]=useState({token:inviteToken,invalid:invalidInvite});
  useEffect(()=>{
    function capture(){
      const href=window.location.href;
      if(!hasChatInvitation(href))return;
      const token=captureChatEntry(href,path=>window.history.replaceState(null,'',path),{
        getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value),
      });
      setEntry({token,invalid:!token});
    }
    capture();
    window.addEventListener('hashchange',capture);
    window.addEventListener('popstate',capture);
    return()=>{window.removeEventListener('hashchange',capture);window.removeEventListener('popstate',capture);};
  },[]);
  function clearInvitation(){
    try{sessionStorage.removeItem(chatInvitationSlot);}catch{/* May be blocked. */}
    setEntry({token:null,invalid:false});
  }
  return <SiteNavigationProvider key={privacyEpoch}><ChatProfileProvider><Screens inviteToken={entry.token} invalidInvite={entry.invalid} onInvitationDone={clearInvitation}/></ChatProfileProvider></SiteNavigationProvider>;
}
