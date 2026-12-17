import {createContext,useContext,useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import type {WorkspaceStage} from '../planning/navigation';

export type Destination='home'|'workspace'|'conversations';
interface Location {destination:Destination;stage:WorkspaceStage;sampleId:string|null}
interface Navigation extends Location {navigate:(destination:Destination,stage?:WorkspaceStage,replace?:boolean,sampleId?:string|null,sessionId?:string|null)=>void}
const Context=createContext<Navigation|null>(null);
export const useSiteNavigation=()=>useContext(Context);
const stageFor=(value:string|null):WorkspaceStage=>value==='plan'?'understanding':value==='transcript'||value==='scratch'?value:'conversation';
function legacyGroupsUrl(){
  return window.location.pathname==='/'&&new URLSearchParams(window.location.search).get('view')==='groups';
}
function readLocation():Location{
  const query=new URLSearchParams(window.location.search);
  const destination=window.location.pathname==='/chat'||legacyGroupsUrl()?'conversations':
    window.location.pathname==='/planner'||query.has('stage')||query.has('session')?'workspace':'home';
  return {destination,stage:destination==='workspace'?stageFor(query.get('stage')??(query.has('sample')?'plan':null)):'conversation',sampleId:destination==='workspace'?query.get('sample'):null};
}
export function SiteNavigationProvider({children}:{children:ReactNode}){
  const [location,setLocation]=useState(readLocation);
  const chatUrl=useRef(window.location.pathname==='/chat'?window.location.pathname+window.location.search:'/chat');
  useEffect(()=>{
    function sync(){
      if(legacyGroupsUrl())window.history.replaceState(null,'','/chat');
      setLocation(readLocation());
    }
    if(legacyGroupsUrl())window.history.replaceState(null,'','/chat');
    window.addEventListener('popstate',sync);window.addEventListener('hashchange',sync);
    return()=>{window.removeEventListener('popstate',sync);window.removeEventListener('hashchange',sync);};
  },[]);
  function navigate(destination:Destination,stage:WorkspaceStage='conversation',replace=false,sampleId:string|null=null,sessionId:string|null=null){
    if(window.location.pathname==='/chat')chatUrl.current=window.location.pathname+window.location.search;
    const next={destination,stage,sampleId},query=new URLSearchParams();
    if(stage!=='conversation')query.set('stage',stage==='understanding'?'plan':stage);
    if(sampleId)query.set('sample',sampleId);
    if(sessionId)query.set('session',sessionId);
    const href=destination==='home'?'/':destination==='conversations'?chatUrl.current:'/planner'+(query.size?'?'+query:'');
    if(href!==window.location.pathname+window.location.search){
      if(replace)window.history.replaceState({fuzl:next},'',href);
      else window.history.pushState({fuzl:next},'',href);
      window.scrollTo(0,0);
    }
    setLocation(next);
  }
  return <Context.Provider value={{...location,navigate}}><div onClick={event=>{
    const anchor=(event.target as Element).closest<HTMLAnchorElement>('a');
    if(!anchor||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||anchor.target||anchor.hasAttribute('download'))return;
    const href=anchor.getAttribute('href');
    const destination=href==='/'?'home':href==='/planner'?'workspace':href==='/chat'?'conversations':null;
    if(!destination)return;
    // Drafts stay with the mounted planner. History carries only navigation metadata.
    event.preventDefault();navigate(destination);
  }}>{children}</div></Context.Provider>;
}
export function PrimaryNavigation({current}:{current:Destination}){
  return <nav className="workspace-nav" aria-label="Main navigation">
    <a className="nav-button" href="/planner" aria-current={current==='workspace'?'page':undefined}>New plan</a>
    <a className="nav-button" href="/chat" aria-current={current==='conversations'?'page':undefined}>Conversations</a>
  </nav>;
}
