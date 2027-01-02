import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import type {TestContext} from 'node:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import {useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {act} from 'react';
import PersonalTravel from './PersonalTravel';
import {ChatFailure} from './client';
import type {ChatClient} from './client';
import {chatVenueResponseSchema} from '@fuzl/planning';
import type {PersonalRouteInput} from '@fuzl/planning';
GlobalRegistrator.register({url:'http://127.0.0.1:5173/',settings:{enableJavaScriptEvaluation:false}});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});after(()=>GlobalRegistrator.unregister());
type Status=ReturnType<typeof chatVenueResponseSchema.parse>;
const initial=()=>chatVenueResponseSchema.parse({canVote:true,canRoute:true,vote:null,counts:{venue:0},routes:[],blocked:[],routeState:null});
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const click=async(button:HTMLElement)=>act(async()=>{button.click();await tick();});
const button=(text:string)=>{const value=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===text);assert.ok(value,text);return value;};
function Harness({client,member='d1111111-1111-4111-8111-111111111111',path='/threads/thread/requests/comparison',status=initial()}:{client:ChatClient;member?:string;path?:string;status?:Status}){
 const [value,setValue]=useState(status),[dirty,setDirty]=useState(false);const panel=useRef<HTMLDetailsElement>(null);
 return <><PersonalTravel client={client} path={path} memberId={member} status={value} panel={panel} dirty={dirty} onDirty={()=>setDirty(true)} onStatus={(next,fresh)=>{setValue(next);setDirty(!fresh);}}/><output data-dirty={dirty}>{JSON.stringify(value.routes)}</output></>;
}
function client(call:ChatClient['call']):ChatClient{return{call,groups:async()=>[],session:async()=>{throw Error('Unused private session');}};}
function position(accuracy=35){return{coords:{latitude:42.412345,longitude:-71.112345,accuracy},timestamp:Date.now()} as GeolocationPosition;}
function result(input:PersonalRouteInput,member='d1111111-1111-4111-8111-111111111111'):Status{return{...initial(),routeState:{id:input.submissionId,state:'ready'},routes:[{memberId:member,id:input.submissionId,shared:false,originKind:'location',mode:input.mode,minutes:{venue:12},approximate:input.origin.kind==='location'&&input.origin.accuracy>250}]};}
async function setup(t:TestContext,get:Geolocation['getCurrentPosition']){
 const geo=Object.getOwnPropertyDescriptor(navigator,'geolocation'),secure=Object.getOwnPropertyDescriptor(window,'isSecureContext');
 Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:get}});Object.defineProperty(window,'isSecureContext',{configurable:true,value:true});
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 t.after(async()=>{await act(async()=>root.unmount());host.remove();if(geo)Object.defineProperty(navigator,'geolocation',geo);else Reflect.deleteProperty(navigator,'geolocation');if(secure)Object.defineProperty(window,'isSecureContext',secure);else Reflect.deleteProperty(window,'isSecureContext');});
 return root;
}

test('closed details shows each real client stage and updates only the submitted member/comparison; duplicate clicks do not route twice',async t=>{
 let success:PositionCallback|undefined,post:PersonalRouteInput|undefined,posts=0;let resolve!:(value:Status)=>void;const gate=new Promise<Status>(done=>{resolve=done;});
 const root=await setup(t,(next)=>{success=next;});
 const api=client(async<T,>(path:string,method='GET',body?:unknown)=>{assert.equal(path,'/threads/thread/requests/comparison/routes');assert.equal(method,'POST');posts++;post=body as PersonalRouteInput;return await gate as T;});
 await act(async()=>root.render(<Harness client={api}/>));assert.equal(document.querySelector<HTMLDetailsElement>('details')!.open,false);
 await click(button('Use my current location'));assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/Finding your starting point/);assert.equal(document.querySelector('.chat-travel-feedback')!.closest('details'),null);assert.equal(posts,0);
 await act(async()=>{success!(position(1500));await tick();});assert.equal(posts,1);assert.equal(post!.origin.kind,'location');assert.equal(post!.mode,'drive');assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/Starting point received.*Calculating/);
 await click(button('Calculating travel…'));assert.equal(posts,1);
 await act(async()=>{resolve(result(post!));await tick();});assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/now on the venue cards/);assert.match(document.querySelector('output')!.textContent!,/d1111111-1111-4111-8111-111111111111.*venue.*12/);assert.equal(document.querySelector('output')!.getAttribute('data-dirty'),'false');assert.equal(document.querySelector<HTMLDetailsElement>('details')!.open,false);assert.equal(sessionStorage.length,0);
});

test('changing mode reuses only the viewer’s current starting point until explicitly recalculated',async t=>{
  const root=await setup(t,success=>success(position()));
  const submissions:PersonalRouteInput[]=[];
  const api=client((async (_path,method,body)=>{
    assert.equal(method,'POST');
    const input=body as PersonalRouteInput;
    submissions.push(input);
    return result(input);
  }) as ChatClient['call']);
  await act(async()=>root.render(<Harness client={api}/>));
  await click(button('Use my current location'));
  assert.equal(submissions.length,1);
  const mode=document.querySelector<HTMLSelectElement>('.chat-route-options select')!;
  await act(async()=>{mode.value='walk';mode.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.equal(submissions.length,1);
  assert.equal(document.querySelector('output')?.dataset.dirty,'true');
  await click(button('Recalculate from this starting point'));
  assert.equal(submissions.length,2);
  assert.deepEqual(submissions[1].origin,submissions[0].origin);
  assert.equal(submissions[1].mode,'walk');
  assert.equal(submissions[1].previousId,submissions[0].submissionId);
  assert.equal(document.querySelector('output')?.dataset.dirty,'false');
});

for(const [label,geo,expected] of [
 ['denied',(_next:PositionCallback,error?:PositionErrorCallback)=>error!({code:1} as GeolocationPositionError),/permission was denied/],
 ['timeout',(_next:PositionCallback,error?:PositionErrorCallback)=>error!({code:3} as GeolocationPositionError),/timed out/],
 ['unavailable',(_next:PositionCallback,error?:PositionErrorCallback)=>error!({code:2} as GeolocationPositionError),/location is unavailable/],
 ['too coarse',(next:PositionCallback)=>next(position(15001)),/too approximate/],
] as const)test(`location ${label} is visible beside the button, offers manual entry and submits no route`,async t=>{
 const root=await setup(t,geo);let posts=0;const api=client(async()=>{posts++;throw Error('Must not request routing');});await act(async()=>root.render(<Harness client={api}/>));await click(button('Use my current location'));
 assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,expected);assert.equal(document.querySelector('.chat-travel-feedback')!.closest('details'),null);assert.ok(document.querySelector<HTMLDetailsElement>('.chat-route-options')!.open);assert.ok(document.querySelector<HTMLDetailsElement>('.chat-route-options details')!.open);assert.equal(posts,0);assert.equal(button('Use my current location').disabled,false);
});

test('lost route response exposes status recovery outside closed details; checking status never repeats POST',async t=>{
 const root=await setup(t,next=>next(position()));let posts=0,reads=0,stored=initial();
 const api=client(async<T,>(_path:string,method='GET',body?:unknown)=>{
  if(method==='POST'){posts++;stored=result(body as PersonalRouteInput);throw new ChatFailure('Route response interrupted.',502,'synthetic-reference','places_network');}
  if(++reads===1)throw Error('Offline status');return stored as T;
 });
 await act(async()=>root.render(<Harness client={api}/>));await click(button('Use my current location'));
 assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/Could not confirm.*synthetic-reference/);assert.equal(button('Refresh current location').disabled,true);
 const check=button('Check travel request status');assert.equal(check.closest('details'),null);await click(check);assert.equal(posts,1);assert.equal(reads,2);assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/now on the venue cards/);assert.equal(button('Refresh current location').disabled,false);
});

test('a definite provider failure has visible reference and deliberate retry while details remain closed',async t=>{
 const root=await setup(t,next=>next(position()));let posts=0,status=initial();const api=client(async<T,>(_path:string,method='GET',body?:unknown)=>{
  if(method==='POST'){posts++;const input=body as PersonalRouteInput;status={...initial(),routeState:{id:input.submissionId,state:'unavailable'}};throw new ChatFailure('Routing service unavailable.',502,'synthetic-reference','places_http');}return status as T;
 });await act(async()=>root.render(<Harness client={api}/>));await click(button('Use my current location'));
 assert.equal(document.querySelector<HTMLDetailsElement>('.chat-route-options')!.open,false);assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/Routing service unavailable.*synthetic-reference/);assert.equal(button('Retry travel estimate').closest('details'),null);assert.equal(posts,1);
});

test('changing member/comparison while geolocation is pending discards the old callback without a route submission',async t=>{
 let callback:PositionCallback|undefined,posts=0;const root=await setup(t,next=>{callback=next;});const api=client(async()=>{posts++;throw Error('Old location must not be submitted');});
 await act(async()=>root.render(<Harness key="a" client={api}/>));await click(button('Use my current location'));await act(async()=>root.render(<Harness key="b" client={api} member="d2222222-2222-4222-8222-222222222222" path="/threads/thread/requests/new-comparison"/>));await act(async()=>{callback!(position());await tick();});assert.equal(posts,0);assert.equal(document.querySelector('.chat-travel-setup')!.getAttribute('data-travel-phase'),'idle');assert.equal(button('Use my current location').disabled,false);
});

test('refreshing the client for the same member does not strand an existing location snapshot',async t=>{
 let callback:PositionCallback|undefined,posts=0;const root=await setup(t,next=>{callback=next;});
 const api=()=>client(async<T,>(_path:string,method='GET',body?:unknown)=>{assert.equal(method,'POST');posts++;return result(body as PersonalRouteInput) as T;});
 await act(async()=>root.render(<Harness client={api()}/>));await click(button('Use my current location'));await act(async()=>root.render(<Harness client={api()}/>));
 await act(async()=>{callback!(position());await tick();});assert.equal(posts,1);assert.equal(document.querySelector('.chat-travel-setup')!.getAttribute('data-travel-phase'),'idle');assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/now on the venue cards/);
});

test('server eligibility explanation and refresh remain visible without opening manual details or requesting routes',async t=>{
 const root=await setup(t,()=>assert.fail('Ineligible comparison must not request geolocation'));
 let reads=0;const denied={...initial(),canRoute:false,routeUnavailableReason:'These options have been replaced or removed. Open the latest options before estimating travel.'};
 const api=client(async<T,>(_path:string,method='GET')=>{assert.equal(method,'GET');reads++;return initial() as T;});
 await act(async()=>root.render(<Harness client={api} status={denied}/>));
 assert.equal(button('Use my current location').disabled,true);
 assert.match(document.querySelector('.chat-travel-feedback')!.textContent!,/replaced or removed/);
 assert.equal(button('Refresh travel status').closest('details'),null);
 await click(button('Refresh travel status'));assert.equal(reads,1);assert.equal(button('Use my current location').disabled,false);
});
