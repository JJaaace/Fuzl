import {useRef,useState} from 'react';
import type {SavedSession} from '@fuzl/planning';
import App from '../App';
import ChatProfileProvider from '../accounts/ChatProfileProvider';
import ChatEntry from '../chat/ChatEntry';
import {useAccount} from '../accounts/AccountProvider';
import {SiteNavigationProvider,useSiteNavigation} from './SiteNavigation';
function Screens({inviteToken}:{inviteToken:string|null}){
  const site=useSiteNavigation()!;
  const openSessionRef=useRef<((saved:SavedSession,focusOuting?:boolean)=>void)|null>(null);
  const [chatOpened,setChatOpened]=useState(site.destination==='conversations');
  // A deliberate navigation mounts Chat once; switching screens then keeps each
  // owner's in-memory draft/session alive. Account epochs reset the whole tree.
  if(site.destination==='conversations'&&!chatOpened)setChatOpened(true);
  return <><div hidden={site.destination==='conversations'}><App openSessionRef={openSessionRef}/></div>{chatOpened&&<div hidden={site.destination!=='conversations'}><ChatEntry inviteToken={inviteToken} onOpenSession={(saved,focusOuting)=>openSessionRef.current?.(saved,focusOuting)}/></div>}</>;
}
export default function SiteWorkspace({inviteToken}:{inviteToken:string|null}){const{privacyEpoch}=useAccount();return <SiteNavigationProvider key={privacyEpoch}><ChatProfileProvider><Screens inviteToken={inviteToken}/></ChatProfileProvider></SiteNavigationProvider>;}
