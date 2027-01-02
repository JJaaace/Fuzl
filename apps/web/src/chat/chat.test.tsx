import assert from 'node:assert/strict';
import { after,test } from 'node:test';
import type { TestContext } from 'node:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { AccountProvider } from '../accounts/AccountProvider';
import { conversationDemo,demoThreadId } from './demo';
import ChatApp from './ChatApp';
import ChatEntry from './ChatEntry';
import type {ComparisonView} from './demo';
import type {VenueScenario, chatVenueResponseSchema} from '@fuzl/planning';
import { writeChatCredential } from './client';
GlobalRegistrator.register({url:'http://127.0.0.1:5173/?design=chat',settings:{enableJavaScriptEvaluation:false,disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});window.confirm=()=>true;
const {act}=await import('react'),{createRoot}=await import('react-dom/client');after(()=>GlobalRegistrator.unregister());
const settle=()=>new Promise<void>(r=>setImmediate(r));
async function wait(check:()=>boolean){for(let n=0;n<300&&!check();n++)await act(async()=>{await new Promise(r=>setTimeout(r,10));});assert.ok(check());}
const button=(name:string,root:ParentNode=document)=>{const found=[...root.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===name);assert.ok(found,name);return found;};
async function click(node:Element){await act(async()=>{(node as HTMLElement).click();await settle();});}
async function type(node:HTMLInputElement|HTMLTextAreaElement,text:string){await act(async()=>{Object.getOwnPropertyDescriptor(node.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,text);node.dispatchEvent(new Event('input',{bubbles:true}));await settle();});}
async function mount(t:TestContext,scenario?:VenueScenario,photos=false,view?:ComparisonView){if(scenario){const before=location.href;history.replaceState(null,'','/?design=chat&venues=1');t.after(()=>history.replaceState(null,'',before));}let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('No real network in fixture UI');});const fixture=conversationDemo(0,!!scenario,scenario,photos,view),client=fixture.client(0),host=document.createElement('div');document.body.append(host);const root=createRoot(host);t.after(async()=>{await act(async()=>root.unmount());host.remove();});await act(async()=>{root.render(<ChatApp client={client} initialId={demoThreadId} demo/>);await settle();});await wait(()=>!!document.querySelector('.chat-composer'));return{fixture,client,calls:()=>calls};}

test('chat waits for account restore and uses its organizer identity despite a stored guest credential',async t=>{
  const previous=location.href;
  history.replaceState(null,'',`/chat?thread=${demoThreadId}`);
  const account={id:crypto.randomUUID(),app_metadata:{provider:'google'},user_metadata:{full_name:'Synthetic organizer'},aud:'authenticated'};
  localStorage.setItem('fuzl-organizer-auth',JSON.stringify({user:account,access_token:'synthetic-organizer-token',refresh_token:'synthetic-refresh-token',expires_at:Date.now()/1000+3600}));
  writeChatCredential({threadId:demoThreadId,memberId:crypto.randomUUID(),joinId:crypto.randomUUID(),credential:'a'.repeat(43)});
  const guestSlot=`fuzl-chat-member-${demoThreadId}`;
  const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
  t.after(async()=>{
    await act(async()=>root.unmount());host.remove();history.replaceState(null,'',previous);
    localStorage.removeItem('fuzl-organizer-auth');sessionStorage.removeItem(guestSlot);
  });
  const config=Promise.withResolvers<Response>();
  const fixture=conversationDemo(0),accountClient=fixture.client(0),guestClient=fixture.client(1);
  const identities:Array<{account:boolean;guest:boolean}>=[];
  t.mock.method(globalThis,'fetch',async(input:string,init?:RequestInit)=>{
    const url=new URL(input,location.origin);
    if(url.pathname==='/api/account-config')return config.promise;
    if(url.origin==='https://auth.fixture.invalid')return Response.json(account);
    if(url.pathname==='/api/private/groups')return Response.json([]);
    if(url.pathname.startsWith('/api/chat/')){
      const headers=new Headers(init?.headers);
      const identity={account:headers.has('authorization'),guest:headers.has('x-chat-credential')};
      identities.push(identity);
      return Response.json(await (identity.account?accountClient:guestClient).call(url.pathname.slice('/api/chat'.length)+url.search));
    }
    throw Error('Unmatched fixture path');
  });
  await act(async()=>{root.render(<AccountProvider><ChatEntry inviteToken={null} invalidInvite={false} onInvitationDone={()=>{}} onOpenSession={()=>{}}/></AccountProvider>);await settle();});
  assert.match(host.textContent!,/Checking your account/);
  assert.deepEqual(identities,[]);
  await act(async()=>{
    config.resolve(Response.json({configured:true,url:'https://auth.fixture.invalid',publishableKey:'synthetic-publishable-only',appOrigin:location.origin}));
    await settle();
  });
  await wait(()=>[...host.querySelectorAll<HTMLButtonElement>('button')].some(node=>node.textContent==='Make a plan'&&!node.disabled));
  assert.ok(host.querySelector('.profile-menu'));
  assert.ok(identities.length>0);
  assert.ok(identities.every(identity=>identity.account&&!identity.guest));
});

test('fixture native discussion → explicit plan → shortlist → shared approval → recorded question uses existing components without network',async t=>{
  const {calls}=await mount(t);assert.match(document.querySelector('.chat-messages')!.textContent!,/Maybe after 7/);assert.equal(document.querySelectorAll('.kind-fuzl').length,0);await click(button('Make a plan'));await wait(()=>!!document.querySelector('.phase-success .chat-idea'));assert.match(document.querySelector('.kind-fuzl')!.textContent!,/Simulated response/);await click(button('View plan →'));await click(document.querySelector('.chat-options summary')!);await click(button('Add to shortlist',document.querySelector('.chat-options .chat-idea')!));assert.match(document.querySelector('.chat-voting summary')!.textContent!,/Shortlist \(1\)/);await click(button('Review suggestion'));assert.ok(document.querySelector('.chat-approval')!.compareDocumentPosition(document.querySelector('.chat-plan-editor .summary-review')!) & Node.DOCUMENT_POSITION_FOLLOWING,'approval stays before the long details');assert.match(document.querySelector('.chat-plan-editor')!.textContent!,/Suggested/);const approve=document.querySelector<HTMLInputElement>('.chat-approval input')!;await click(approve);await click(button('Use this plan'));await wait(()=>!document.querySelector('.chat-approval'));assert.match(document.querySelector('.chat-plan-editor')!.textContent!,/Applied · revision 1/);await click([...document.querySelectorAll('.chat-tabs button')].find(b=>b.textContent==='Chat')!);
  await type(document.querySelector('#chat-message-input')!,'@Fuzl when is Sam available?');await click(button('Send'));await wait(()=>document.querySelectorAll('.kind-fuzl').length>=2);assert.match(document.querySelector('.chat-messages')!.textContent!,/Maybe after 7/);assert.equal(calls(),0);
});
test('ordinary sends do not invoke AI; failures keep an optimistic message and retry its exact submission safely',async t=>{
  const {fixture,client,calls}=await mount(t);let fail=true;const original=client.call.bind(client),sent:unknown[]=[];client.call=async(path,method,body,signal)=>{if(path.endsWith('/messages')&&method==='POST'){sent.push(body);if(fail)throw Error('Synthetic send interrupted');}return original(path,method,body,signal);};
  await type(document.querySelector('#chat-message-input')!,'A synthetic ordinary message.');await click(button('Send'));await wait(()=>!!document.querySelector('.is-optimistic button'));assert.match(document.querySelector('.is-optimistic')!.textContent!,/Not sent/);fail=false;await click(button('Retry send'));await wait(()=>!document.querySelector('.is-optimistic'));assert.deepEqual(sent[0],sent[1]);assert.equal((await fixture.client(0).call<{requests:unknown[]}>(`/threads/${demoThreadId}`)).requests.length,0);assert.equal(calls(),0);
});
test('later availability is an explicit proposal and cancellation/errors settle the mascot without changing the applied plan',async t=>{
  const {fixture,calls}=await mount(t);await click(button('Make a plan'));await wait(()=>!!document.querySelector('.phase-success .chat-idea'));await act(async()=>{await fixture.availabilityChange();await settle();});assert.match(document.querySelector('.chat-messages')!.textContent!,/exact Friday is still unknown/);assert.match(document.querySelector('.chat-messages')!.textContent!,/Chat or planning details changed after this reply/);fixture.setMode('error');await click(button('Make a plan'));await wait(()=>!!document.querySelector('.phase-error'));assert.equal((await fixture.client(0).call<{sharedVersion:number}>(`/threads/${demoThreadId}`)).sharedVersion,0);assert.equal(calls(),0);
});
test('quick success, cancellation and repeated requests keep the fixture shared plan unchanged until approval',async t=>{
 const {fixture,calls}=await mount(t);
 fixture.setMode('slow');
 await click(button('Make a plan'));
 assert.ok(document.querySelector('.phase-thinking'));
 await click(button('Cancel request'));
 await wait(()=>!!document.querySelector('.phase-cancelled'));
 assert.equal((await fixture.client(0).call<{sharedVersion:number}>(`/threads/${demoThreadId}`)).sharedVersion,0);
 fixture.setMode('fast');await click(button('Make a plan'));await wait(()=>!!document.querySelector('.phase-success'));await click(button('Make a plan'));await wait(()=>document.querySelectorAll('.kind-fuzl').length>=2&&!!document.querySelector('.phase-success'));assert.equal((await fixture.client(0).call<{sharedVersion:number}>(`/threads/${demoThreadId}`)).sharedVersion,0);assert.equal(calls(),0);
});
test('two simulated identities receive the same history, recover missed messages, and lose removed access',async t=>{
 const {fixture,calls}=await mount(t);const guestClient=fixture.client(1),guestHost=document.createElement('div'),guestRoot=createRoot(guestHost);document.body.append(guestHost);t.after(async()=>{await act(async()=>guestRoot.unmount());guestHost.remove();});await act(async()=>{guestRoot.render(<ChatApp client={guestClient} initialId={demoThreadId} demo/>);await settle();});await wait(()=>!!guestHost.querySelector('.chat-composer'));const text=guestHost.querySelector<HTMLTextAreaElement>('#chat-message-input')!;await type(text,'Synthetic guest message');await click(button('Send',guestHost));await wait(()=>[...document.querySelectorAll('.chat-messages')].every(m=>m.textContent?.includes('Synthetic guest message')));
 await act(async()=>{fixture.offline();await settle();});assert.match(guestHost.textContent!,/fixture/i);await act(async()=>{fixture.offline();await fixture.client(0).call(`/threads/${demoThreadId}/messages`,'POST',{submissionId:crypto.randomUUID(),text:'Recovered after interruption'});await settle();});await wait(()=>guestHost.textContent!.includes('Recovered after interruption'));
 const thread=await fixture.client(0).call<{members:{id:string;name:string}[]}>(`/threads/${demoThreadId}`);await act(async()=>{await fixture.client(0).call(`/threads/${demoThreadId}/members/${thread.members.find(m=>m.name==='Sam')!.id}`,'DELETE');await settle();});await wait(()=>guestHost.textContent!.includes('Conversation access ended'));assert.ok(!guestHost.querySelector('.chat-messages'));assert.equal(calls(),0);
});

test('chat keeps drafts through tab changes, protects composition and only sends on plain Enter',async t=>{
  const {calls}=await mount(t);
  const input=document.querySelector<HTMLTextAreaElement>('#chat-message-input')!;
  const text='Bring the blue backpack';
  await type(input,text);
  for(const tab of ['Plan','People','Chat'])await click(button(tab,document.querySelector('.chat-tabs')!));
  assert.equal(input.value,text);
  assert.equal(document.querySelectorAll('.chat-tabs [aria-current]').length,1);
  const enter=async (init:KeyboardEventInit)=>act(async()=>{
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,...init}));
    await settle();
  });
  await enter({shiftKey:true});
  await enter({isComposing:true});
  assert.equal(input.value,text);
  await enter({});
  await wait(()=>document.querySelector('.chat-messages')!.textContent!.includes(text));
  assert.equal(input.value,'');
  assert.equal(document.querySelector('.kind-fuzl'),null);
  assert.equal(calls(),0);
});

test('a lost response recovers the completed receipt without starting a second request',async t=>{
  const {client}=await mount(t);
  const original=client.call.bind(client);
  let posts=0,reads=0;
  client.call=async(path,method,body,signal)=>{
    if(path.endsWith('/requests')&&method==='POST'){
      posts++;
      await original(path,method,body,signal);
      throw new Error('Synthetic interrupted response after commit');
    }
    if(path.includes('/requests/')&&method==='GET')reads++;
    return original(path,method,body,signal);
  };
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.phase-success .chat-idea'));
  assert.equal(posts,1);
  assert.equal(reads,1);
  assert.equal(document.querySelectorAll('.kind-fuzl').length,1);
});

test('definite provider failure recovers the terminal receipt and enables a deliberate retry while keeping the applied plan',async t=>{
  const {fixture,client}=await mount(t);
  fixture.setMode('fast');
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.phase-success .chat-idea'));
  await click(button('View plan →'));
  await click(button('Review suggestion'));
  await click(document.querySelector('.chat-approval input')!);
  await click(button('Use this plan'));
  await wait(()=>!document.querySelector('.chat-approval'));
  const baseline=await client.call<{sharedVersion:number;sharedSummary:unknown}>(`/threads/${demoThreadId}`);
  await click(button('Chat',document.querySelector('.chat-tabs')!));
  const original=client.call.bind(client);
  let posts=0,reads=0;
  client.call=async(path,method,body,signal)=>{
    if(path.endsWith('/requests')&&method==='POST')posts++;
    if(path.includes('/requests/')&&method==='GET')reads++;
    return original(path,method,body,signal);
  };
  fixture.setMode('error');
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.phase-error button')&&!button('Make a plan').disabled);
  assert.equal(posts,1);
  assert.equal(reads,1);
  assert.equal(button('Retry').disabled,false);
  assert.match(document.querySelector('.phase-error')!.textContent!,/Planning failed. Retry when ready/);
  assert.doesNotMatch(document.querySelector('.phase-error')!.textContent!,/Try again\?|Check the previous request/);
  const after=await client.call<typeof baseline>(`/threads/${demoThreadId}`);
  assert.equal(after.sharedVersion,baseline.sharedVersion);
  assert.deepEqual(after.sharedSummary,baseline.sharedSummary);
  fixture.setMode('fast');
  await click(button('Retry'));
  await wait(()=>!!document.querySelector('.phase-success .chat-idea'));
  assert.equal(posts,2,'a new provider request requires explicit Retry');
});

test('uncertain status stays blocked until Check request status reads the failed receipt, without sending another plan',async t=>{
  const {fixture,client}=await mount(t);
  fixture.setMode('error');
  const original=client.call.bind(client);
  let posts=0,reads=0;
  client.call=async(path,method,body,signal)=>{
    if(path.endsWith('/requests')&&method==='POST')posts++;
    if(path.includes('/requests/')&&method==='GET'){
      if(++reads===1)throw Error('Synthetic lost status response');
    }
    return original(path,method,body,signal);
  };
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.phase-error')&&!!document.querySelector('.phase-error button:not(:disabled)'));
  assert.ok(button('Make a plan').disabled);
  assert.match(document.querySelector('.phase-error')!.textContent!,/Check request status to continue/);
  assert.doesNotMatch(document.querySelector('.phase-error')!.textContent!,/Try again\?/);
  await click(button('Check request status'));
  await wait(()=>!button('Make a plan').disabled);
  assert.equal(posts,1);
  assert.equal(reads,2);
  assert.equal(button('Retry').disabled,false);
});

test('a pending receipt keeps planning blocked until an explicit status check observes completion',async t=>{
  const {fixture,client}=await mount(t);
  fixture.setMode('fast');
  const original=client.call.bind(client);
  let posts=0,reads=0;
  client.call=async(path,method,body,signal)=>{
    if(path.endsWith('/requests')&&method==='POST'){
      posts++;
      await original(path,method,body,signal);
      throw Error('Synthetic interrupted acknowledgement');
    }
    const result=await original(path,method,body,signal);
    if(path.includes('/requests/')&&method==='GET'&&++reads===1)return {...result as object,state:'pending',plan:null};
    return result;
  };
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.phase-pending'));
  assert.ok(button('Make a plan').disabled);
  await click(button('Check request status'));
  await wait(()=>!!document.querySelector('.phase-success .chat-idea'));
  assert.equal(button('Make a plan').disabled,false);
  assert.equal(posts,1);
  assert.equal(reads,2);
});


test('open-ended venue fixture opens three distinct cards with honest unknowns, accepts changed votes, and keeps a confirmed plan through a new request',async t=>{
  const {client}=await mount(t,'open');
  await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  assert.match(document.querySelector('.chat-venue-compare')!.textContent!,/Fixture data only/);
  assert.match(document.querySelector('.chat-venue-compare')!.textContent!,/Add your starting point/);
  assert.match(document.querySelector('.chat-venue-compare')!.textContent!,/other costs unknown|Cost unknown/);
  const cards=document.querySelectorAll('.chat-venue-card');
  await wait(()=>!button('Vote for this',cards[0]).disabled);
  await click(button('Vote for this',cards[0]));
  await click(button('Vote for this',cards[1]));
  assert.equal(button('Your vote',cards[1]).getAttribute('aria-pressed'),'true');
  await click(button('Review choice',cards[1]));
  await click(document.querySelector('.chat-approval input')!);
  await click(button('Confirm shared plan'));
  await wait(()=>!document.querySelector('.chat-approval'));
  const confirmed=await client.call<{sharedVersion:number;requests:{id:string;state:string;plan:{venues:unknown}}[]}>(`/threads/${demoThreadId}`);
  const applied=confirmed.requests.find(request=>request.state==='applied');
  assert.ok(applied?.plan.venues);
  await click(button('Chat',document.querySelector('.chat-tabs')!));
  await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-compare').length>1);
  const next=await client.call<typeof confirmed>(`/threads/${demoThreadId}`);
  assert.equal(next.sharedVersion,confirmed.sharedVersion);
  assert.deepEqual(next.requests.find(request=>request.id===applied.id),applied);
});

test('a no-match venue fixture keeps the requested activity visible without unrelated padding',async t=>{
  await mount(t,'no-match');
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.chat-venue-compare .chat-empty'));
  assert.equal(document.querySelectorAll('.chat-venue-card').length,0);
  assert.match(document.querySelector('.chat-venue-compare')!.textContent!,/No listed history museum.*wider radius/);
  assert.ok(button('Refine the search'));
});

test('confirming a flexible alternative presents the chosen shared plan without an optional-alternatives heading',async t=>{
  await mount(t,'flexible');
  await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.chat-venue-alternatives'));
  const cards=document.querySelectorAll('.chat-venue-card');
  await click(button('Review choice',cards[1]));
  await click(document.querySelector('.chat-approval input')!);
  await click(button('Confirm shared plan'));
  await wait(()=>!!document.querySelector('.chat-venue-compare[data-confirmed=true]'));
  assert.match(document.querySelector('.chat-venue-compare h2')!.textContent!,/Shared plan/);
  assert.equal(document.querySelectorAll('.chat-venue-alternatives').length,0);
  assert.doesNotMatch(document.querySelector('.chat-venue-compare')!.textContent!,/Optional alternative/);
});

test('personal routes use separate origins, remain private, reuse valid results, invalidate on mode changes and recover from failure',async t=>{
  const {fixture,client}=await mount(t,'open');
  await click(button('Make a plan'));await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  await click(document.querySelector('.chat-route-options > summary')!);
  await click(document.querySelector('.chat-route-options details > summary')!);
  const zip=document.querySelector<HTMLInputElement>('input[placeholder="02108"]')!;
  await type(zip,'02108');await click(button('Estimate from this starting point'));
  await wait(()=>document.querySelector('.chat-venue-card')!.textContent!.includes('About 10 min driving'));
  assert.equal(fixture.routeCalls,1);
  assert.match(document.querySelector('.chat-venue-card')!.textContent!,/Approx. from your ZIP code/);
  const thread=await client.call<{requests:{id:string}[]}>(`/threads/${demoThreadId}`),path=`/threads/${demoThreadId}/requests/${thread.requests[0].id}`;
  const friend=fixture.client(1);
  let other:{routes:{memberId:string;minutes:Record<string,number>}[]}={routes:[]};
  await act(async()=>{other=await friend.call(path+'/routes','POST',{submissionId:crypto.randomUUID(),previousId:null,origin:{kind:'zip',text:'02445'},mode:'drive'});await settle();});
  assert.ok(Object.values(other.routes[0].minutes).includes(15));
  const me=await client.call<{routes:unknown[]}>(path+'/venues');assert.equal(me.routes.length,1);
  await click(button('Estimate from this starting point'));assert.equal(fixture.routeCalls,2,'Only the friend added a second route; the same starting point reuses the current estimate');
  const originalCall=client.call;
  const held=Promise.withResolvers<void>();let holdNext=true,captured=false;
  t.mock.method(client,'call',async function<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
    const value=await originalCall<T>(path,method,body,signal);
    if(holdNext&&path.endsWith('/venues')&&method==='GET'){holdNext=false;captured=true;await held.promise;}
    return value;
  });
  await click(button('Chat'));await click(button('Plan'));await wait(()=>captured);
  const travelMode=document.querySelector<HTMLSelectElement>('.chat-route-options > label select')!;
  await act(async()=>{travelMode.value='walk';travelMode.dispatchEvent(new Event('change',{bubbles:true}));await settle();});
  assert.doesNotMatch(document.querySelector('.chat-venue-card')!.textContent!,/About 10 min driving/);
  assert.match(document.querySelector('.chat-venue-card .chat-venue-details:not(.chat-personal-fit)')!.textContent!,/You · Unknown/,'Changed private origins also invalidate the own-row in expanded group details');
  assert.ok([...document.querySelectorAll('.chat-venue-card .chat-personal-fit [data-fit="unknown"]')].some(row=>row.textContent?.startsWith('Travel')));
  await click(button('Estimate from this starting point'));
  await wait(()=>document.querySelector('.chat-venue-card')!.textContent!.includes('About 30 min walking'));
  await act(async()=>{held.resolve();await settle();});
  assert.match(document.querySelector('.chat-venue-card')!.textContent!,/About 30 min walking/,'A late GET cannot restore the prior origin/mode estimate');
  const callsBeforeNavigation=fixture.routeCalls;
  await click(button('Chat'));await click(button('Plan'));
  assert.equal(fixture.routeCalls,callsBeforeNavigation,'Navigation and reads never invoke routing');
  fixture.setRouteMode('error');await type(zip,'02445');await click(button('Estimate from this starting point'));
  await wait(()=>document.querySelector('.chat-travel-feedback')!.textContent!.includes('Synthetic routing is unavailable'));
  assert.doesNotMatch(document.querySelector('.chat-venue-card')!.textContent!,/About 30 min walking/);
  assert.equal(fixture.routeCalls,4);
  fixture.setRouteMode('success');await click(button('Retry travel estimate'));
  await wait(()=>document.querySelector('.chat-venue-card')!.textContent!.includes('About 45 min walking'));
  assert.equal(fixture.routeCalls,5);
});

test('editing preferences refreshes an open fit without restoring a delayed copy or requesting plans or routes',async t=>{
  const {client,fixture,calls}=await mount(t,'open');
  await click(button('Make a plan'));
  const firstFit=()=>document.querySelector('.chat-venue-card .chat-personal-fit')!;
  await wait(()=>!!firstFit()?.querySelector('ul'));
  await click(firstFit().querySelector('summary')!);
  const original=client.call,hold=Promise.withResolvers<void>();
  let reads=0,posts=0;
  t.mock.method(client,'call',async function<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
    if(method!=='GET')posts++;
    const value=await original<T>(path,method,body,signal);
    if(method!=='GET'||!path.endsWith('/venues'))return value;
    if(++reads===1){await hold.promise;return value;}
    const status=value as ReturnType<typeof chatVenueResponseSchema.parse>;
    for(const fit of status.personalFit??[])fit.rows=fit.rows.map(row=>row.kind==='activity'?{...row,status:'info',detail:'No saved activity choice to compare.'}:row);
    return value;
  });
  await act(async()=>{window.dispatchEvent(new Event('focus'));await settle();});
  await wait(()=>reads===1);
  await act(async()=>{window.dispatchEvent(new Event('fuzl:preferences-changed'));await settle();});
  await wait(()=>firstFit().textContent!.includes('No saved activity choice to compare.'));
  await act(async()=>{hold.resolve();await settle();});
  assert.ok(firstFit().hasAttribute('open'));
  assert.match(firstFit().textContent!,/No saved activity choice to compare/);
  assert.equal(posts,0);
  assert.equal(fixture.routeCalls,0);
  assert.equal(calls(),0);
});

test('location permission is requested only on click; denial opens manual entry and a granted approximate snapshot routes once',async t=>{
  const {fixture}=await mount(t,'open');
  const before=Object.getOwnPropertyDescriptor(window.navigator,'geolocation'),secure=Object.getOwnPropertyDescriptor(window,'isSecureContext');
  let calls=0,denied=true;
  Object.defineProperty(window,'isSecureContext',{value:true,configurable:true});
  Object.defineProperty(window.navigator,'geolocation',{configurable:true,value:{getCurrentPosition(success:PositionCallback,error:PositionErrorCallback){calls++;if(denied)error({code:1} as GeolocationPositionError);else success({coords:{latitude:42.412345,longitude:-71.112345,accuracy:1500},timestamp:Date.now()} as GeolocationPosition);}}});
  t.after(()=>{if(before)Object.defineProperty(window.navigator,'geolocation',before);else Reflect.deleteProperty(window.navigator,'geolocation');if(secure)Object.defineProperty(window,'isSecureContext',secure);else Reflect.deleteProperty(window,'isSecureContext');});
  await click(button('Make a plan'));await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  assert.equal(calls,0);assert.equal(document.querySelector<HTMLDetailsElement>('.chat-route-options')!.open,false);
  await click(button('Use my current location'));await wait(()=>document.querySelector('.chat-travel-feedback')!.textContent!.includes('permission was denied'));
  assert.equal(document.querySelector('.chat-travel-feedback')!.closest('details'),null);
  assert.equal(fixture.routeCalls,0);assert.ok(document.querySelector<HTMLDetailsElement>('.chat-route-options details')!.open);
  denied=false;await click(button('Use my current location'));
  await wait(()=>document.querySelector('.chat-venue-card')!.textContent!.includes('About 12 min driving'));
  assert.equal(calls,2);assert.equal(fixture.routeCalls,1);
  assert.match(document.querySelector('.chat-route-options')!.textContent!,/1500 m/);
  assert.match(document.querySelector('.chat-venue-card')!.textContent!,/approximate location/);
  assert.ok(button('Refresh current location'));
});


test('photo layout fixtures retain accessible attribution, neutral alt and voting when an image breaks',async t=>{
  await mount(t,'open',true);await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  const cards=document.querySelectorAll('.chat-venue-card'),photo=cards[0].querySelector<HTMLImageElement>('.chat-venue-image img')!;
  assert.equal(photo.loading,'lazy');assert.match(photo.alt,/not venue evidence/);
  assert.equal(cards[0].querySelector('figcaption a')!.textContent,'Synthetic layout fixture');
  assert.match(cards[2].querySelector('.chat-venue-image')!.textContent!,/Photo unavailable/);
  await act(async()=>{photo.dispatchEvent(new Event('load'));await settle();});
  assert.equal(photo.dataset.loaded,'true');
  await act(async()=>{photo.dispatchEvent(new Event('error'));await settle();});
  assert.equal(cards[0].querySelector('.chat-venue-image img'),null);
  assert.match(cards[0].querySelector('.chat-venue-image')!.textContent!,/Photo unavailable/);
  await click(button('Vote for this',cards[0]));await wait(()=>cards[0].textContent!.includes('1 vote'));
  assert.ok(button('Review choice',cards[0]));
});


for(const [view,count] of [['one',1],['two',2],[undefined,3]] as const)test(`comparison keeps ${count} options compact with one shared time and collapsed fit and Details controls`,async t=>{
  await mount(t,'open',true,view);await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-card').length===count);
  assert.equal(document.querySelectorAll('.chat-comparison-time').length,1);
  assert.equal(document.querySelectorAll('.chat-venue-card details:not([open])').length,count*2);
  assert.ok([...document.querySelectorAll('.chat-venue-card')].every(card=>
    [...card.querySelectorAll('summary')].map(summary=>summary.textContent).join('|')==='My fit|Details'));
  assert.ok([...document.querySelectorAll('.chat-venue-card dt')].every(label=>label.textContent!==' When'));
  assert.ok(document.querySelector('[aria-label="Change proposed date and time"]'));
  assert.doesNotMatch(document.querySelector('.chat-venue-compare')!.textContent!,/Matches the activity and search area|Still needs checking/);
});

test('firm conflict stays visible and unavailable for votes or organizer choice',async t=>{
  await mount(t,'open',false,'conflict');await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  const card=document.querySelector('.chat-venue-card')!;
  assert.match(card.querySelector('.chat-venue-cautions')!.textContent!,/Exceeds a firm spending limit/);
  assert.equal(button('Vote for this',card).disabled,true);
  assert.equal(button('Review choice',card).disabled,true);
  assert.equal(card.getAttribute('data-pick'),'false');
});

test('new options keep the confirmed choice in a closed compact Current plan with its own unchanged request',async t=>{
  const {client}=await mount(t,'open');await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  const cards=document.querySelectorAll('.chat-venue-card');
  await click(button('Vote for this',cards[1]));
  assert.equal(button('Review choice',cards[1]).className,'primary');
  await click(button('Review choice',cards[1]));await click(document.querySelector('.chat-approval input')!);await click(button('Confirm shared plan'));
  await wait(()=>!document.querySelector('.chat-approval'));
  const before=await client.call<{requests:{id:string;state:string;plan:unknown}[]}>(`/threads/${demoThreadId}`),confirmed=before.requests.find(request=>request.state==='applied');
  await click(button('Chat',document.querySelector('.chat-tabs')!));await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.chat-current-plan'));
  const previous=document.querySelector<HTMLDetailsElement>('.chat-current-plan')!;
  assert.equal(previous.open,false);assert.match(previous.querySelector('summary')!.textContent!,/Current plan.*Demo riverside café/);
  assert.match(document.querySelector('.chat-venue-compare[aria-label="New options"]')!.textContent!,/stays until the organizer confirms/);
  await click(previous.querySelector('summary')!);assert.equal(previous.open,true);
  const after=await client.call<typeof before>(`/threads/${demoThreadId}`);assert.deepEqual(after.requests.find(request=>request.id===confirmed!.id),confirmed);
});

test('a failed planning attempt remains actionable in Plan without hiding the previous comparison',async t=>{
  const {fixture}=await mount(t,'open');await click(button('Make a plan'));
  await wait(()=>document.querySelectorAll('.chat-venue-card').length===3);
  await click(button('Chat',document.querySelector('.chat-tabs')!));fixture.setMode('error');await click(button('Make a plan'));
  await wait(()=>!!document.querySelector('.phase-error'));
  await click(button('Plan',document.querySelector('.chat-tabs')!));
  await wait(()=>!!document.querySelector('.chat-plan-failure'));
  assert.match(document.querySelector('.chat-plan-failure')!.textContent!,/Synthetic|Simulated/);
  assert.equal(document.querySelectorAll('.chat-venue-card').length,3,'Earlier valid options remain available');
  await click(button('View request in Chat'));
  assert.equal(document.querySelector<HTMLElement>('.chat-conversation')!.hidden,false);
  assert.equal(document.querySelector<HTMLElement>('.chat-plan-pane')!.hidden,true);
});


test('source-inconsistent receipt keeps options visible but blocks voting and review with the specific timing reason',async t=>{
  const {client}=await mount(t,'open');const original=client.call;
  t.mock.method(client,'call',async(...args:Parameters<typeof original>)=>{
    const result=await original(...args);
    return args[0].endsWith('/venues')?Object.assign({},result,{canVote:false,canRoute:false,timingIssue:'The proposed 2026-12-19 outing conflicts with another participant’s recorded firm availability.'}):result;
  });
  await click(button('Make a plan'));await wait(()=>!!document.querySelector('.chat-venue-compare [role=alert]'));
  assert.equal(document.querySelectorAll('.chat-venue-card').length,3);
  assert.match(document.querySelector('.chat-venue-compare [role=alert]')!.textContent!,/2026-12-19.*firm availability.*confirmed plan is unchanged/);
  for(const card of document.querySelectorAll('.chat-venue-card')){assert.ok(button('Vote for this',card).disabled);assert.ok(button('Review choice',card).disabled);}
  assert.ok(document.querySelector('.chat-venue-compare[data-comparison-id]'));
});

test('availability conflict names each stable member, distinguishes guest/account and links directly to People and Chat',async t=>{
 await mount(t,'open',false,'availability');await click(button('Make a plan'));await wait(()=>!!document.querySelector('.chat-availability-conflict'));
 const view=document.querySelector('.chat-availability-conflict')!;
 assert.match(view.textContent!,/Alex.*Organizer.*Signed-in account.*Sam.*Signed-in account.*Jordan.*Browser guest/);
 assert.match(view.textContent!,/12:30 PM–1:30 PM/);assert.match(view.textContent!,/nobody is removed or merged automatically/);
 await click(button('Review people',view));await wait(()=>!!document.querySelector('.chat-people:not([hidden])'));
 assert.match(document.querySelector('.chat-people')!.textContent!,/Browser guest/);
 await click(button('Plan',document.querySelector('.chat-tabs')!));await click(button('Update my availability in Chat',document.querySelector('.chat-availability-conflict')!));await wait(()=>document.querySelector<HTMLElement>('.chat-conversation')!.hidden===false);
});
