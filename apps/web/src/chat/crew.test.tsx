import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import {emptySummary} from '@fuzl/planning';
import type {ChatThread,ChatMember} from '@fuzl/planning';
import type {ChatClient} from './client';
import CrewPeople from './CrewPeople';
import CrewInviteCard from './CrewInviteCard';
import {crewStatus,memberFacts,personAccent} from './crew-presentation';
GlobalRegistrator.register({url:'http://127.0.0.1:5173',settings:{disableJavaScriptFileLoading:true,enableCSSFileLoading:false}});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const {act}=await import('react'),{createRoot}=await import('react-dom/client');after(()=>GlobalRegistrator.unregister());
const members:ChatMember[]=Array.from({length:8},(_,i)=>({id:`d${i+1}111111-1111-4111-8111-111111111111`,name:i<2?'Same name':'Person '+i,role:i===0?'organizer':'member',identity:i===2?'guest':'account',active:i!==2,canAI:i===0,planningParticipantId:null}));
function fixture(index=0):ChatThread{return{id:'a1111111-1111-4111-8111-111111111111',groupId:'b1111111-1111-4111-8111-111111111111',sessionId:'c1111111-1111-4111-8111-111111111111',title:'Synthetic crew',destination:null,groupName:'Fixture',version:1,contentVersion:1,sharedVersion:0,me:members[index],members:structuredClone(members),sharedSummary:emptySummary(),requests:[]};}
const settle=()=>new Promise<void>(r=>setImmediate(r));
async function click(el:Element|null){assert.ok(el);await act(async()=>{(el as HTMLElement).click();await settle();});}
const find=(host:ParentNode,name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)??null;

test('crew keeps stable identities, truthful unknown statuses, six seats plus bench, keyboard movement and organizer-only access controls',async t=>{
 const thread=fixture(),host=document.body.appendChild(document.createElement('div')),root=createRoot(host),calls:string[]=[];
 const client={call:async(path:string)=>{calls.push(path);return[];}} as unknown as ChatClient;
 const props={thread,client,active:true,invite:{current:null},onRefresh:async()=>{},onRemove:()=>{},demo:true,saved:null,error:'',settings:<p>Manage saved group</p>,settingsOpen:false,onSettings:()=>{},onInvite:()=>{}};
 t.after(async()=>{await act(async()=>root.unmount());host.remove();});
 await act(async()=>{root.render(<CrewPeople {...props}/>);await settle();});
 assert.equal(host.querySelectorAll('.crew-scene .crew-seat').length,6);assert.equal(host.querySelectorAll('.crew-invite-seat').length,1);
 assert.match(host.textContent!,/Joining the chat isn’t an RSVP/);assert.ok(!/Not coming|Hasn.t replied|\bIn\b/.test(host.querySelector('.crew-scene')!.textContent!));
 await click(find(host,'+2 more'));assert.equal(host.querySelectorAll('.crew-seat').length,8);
 const seats=[...host.querySelectorAll<HTMLButtonElement>('.crew-seat')];seats[7].focus();await act(()=>{seats[7].dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));});assert.equal(document.activeElement,seats[0]);
 await click(seats[1]);assert.equal(host.querySelector('.crew-detail h3')!.textContent,'Same name');assert.equal(host.querySelectorAll('.crew-detail .crew-fact-chips button').length,0);assert.match(host.querySelector('.crew-lock-hint')!.textContent!,/Only this person/);
 await click(seats[2]);assert.match(host.querySelector('.crew-detail')!.textContent!,/Access ended.*Re-invite/s);
 assert.equal(calls.filter(p=>p.endsWith('/invites')).length,1);
 await act(async()=>{root.render(<CrewPeople {...props} thread={fixture(1)}/>);await settle();});
 assert.equal(host.querySelectorAll('.crew-invite-card').length,0);
 await click(host.querySelector('.crew-invite-seat'));assert.match(host.querySelector('.crew-invite-notice')!.textContent!,/Ask the organizer/);
});

test('own chips reuse validated editors, preserve unknown/zero, bind attribution, refresh and highlight only the saved fact',async t=>{
 let thread=fixture();thread.sharedSummary.participants=[{id:thread.me.id,name:'Same name'}];
 thread.sharedSummary.facts=[{id:'own-budget',kind:'budget',amount:20,currency:'USD',subject:{kind:'participant',participantId:thread.me.id},sourceIds:[],status:'confirmed',strength:'firm'}];
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host),writes:unknown[]=[];
 const client={call:async(path:string,method:string,body:{fact:typeof thread.sharedSummary.facts[number]})=>{if(method==='PUT'){writes.push(body);thread={...thread,contentVersion:2,sharedSummary:{...thread.sharedSummary,facts:[body.fact]}};return{factId:body.fact.id};}assert.ok(path.endsWith('/invites'));return[];}} as unknown as ChatClient;
 function render(){root.render(<CrewPeople thread={thread} client={client} active invite={{current:null}} onRefresh={async()=>{render();}} onRemove={()=>{}} demo saved={null} error="" settings={null} settingsOpen={false} onSettings={()=>{}} onInvite={()=>{}}/>);}
 t.after(async()=>{await act(async()=>root.unmount());host.remove();});
 await act(async()=>{render();await settle();});await click(host.querySelector('[data-fact-id="own-budget"]'));
 assert.equal(host.querySelectorAll('.crew-inline-editor select[aria-label="Applies to"]').length,0);
 const amount=host.querySelector<HTMLInputElement>('.crew-inline-editor input[inputmode=decimal]')!;assert.ok(amount);
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(amount,'0');amount.dispatchEvent(new Event('input',{bubbles:true}));await settle();});
 await click(find(host,'Apply changes'));for(let i=0;i<10&&!host.querySelector('[data-changed=true]');i++)await act(settle);
 assert.equal(writes.length,1);assert.match(host.querySelector('[data-fact-id="own-budget"]')!.textContent!,/\$0/);assert.ok(host.querySelector('[data-changed=true]'));
 assert.match(host.textContent!,/confirmed outing is unchanged/);
 const other={...thread.me,id:members[1].id};assert.deepEqual(memberFacts(thread,other),[]);assert.equal(crewStatus(thread,other).label,'Availability unknown');assert.equal(personAccent(thread.me.id),personAccent(thread.me.id));
});

test('invitation QR is generated locally, copy errors recover, and a successful copy has truthful feedback',async t=>{
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host),errors:string[]=[],copied:string[]=[];
 t.after(async()=>{await act(async()=>root.unmount());host.remove();});
 t.mock.method(navigator.clipboard,'writeText',async (text:string)=>{copied.push(text);});
 await act(async()=>root.render(<CrewInviteCard url="https://fixture.invalid/chat#invite=synthetic-only" demo={false} onError={e=>errors.push(e)}/>));
 await click(find(host,'Show QR'));assert.ok(host.querySelector('svg[role=img] path'));assert.equal(host.querySelectorAll('img').length,0);
 await click(find(host,'Copy link'));assert.equal(copied.length,1);assert.ok(find(host,'✓ Copied'));assert.deepEqual(errors,[]);
 t.mock.method(navigator.clipboard,'writeText',async()=>{throw Error('denied');});await click(find(host,'✓ Copied'));assert.match(errors[0],/copy it manually/);
});

test('existing thread refresh produces one visible arrival, ignores repeated polling and preserves selected identity',async t=>{
 const thread=fixture();thread.members=thread.members.slice(0,1);const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 const client={call:async()=>[]} as unknown as ChatClient;
 function render(value:ChatThread){root.render(<CrewPeople thread={value} client={client} active invite={{current:null}} onRefresh={async()=>{}} onRemove={()=>{}} demo saved={null} error="" settings={null} settingsOpen={false} onSettings={()=>{}} onInvite={()=>{}}/>);}
 t.after(async()=>{await act(async()=>root.unmount());host.remove();});
 await act(async()=>{render(thread);await settle();});assert.equal(host.querySelectorAll('.crew-arrival-toast').length,0);
 const next={...thread,members:[...thread.members,members[1]],version:2};
 await act(async()=>{render(next);await new Promise(r=>setTimeout(r,10));});
 for(let n=0;n<5&&!host.querySelector('.crew-arrival-toast');n++)await act(async()=>{await new Promise(r=>setTimeout(r,10));});
 assert.match(host.querySelector('.crew-arrival-toast')!.textContent!,/Same name joined the crew/);assert.equal(host.querySelectorAll('[data-arrival=true]').length,1);
 await act(async()=>{render({...next,members:[...next.members],version:3});await settle();});
 assert.equal(host.querySelectorAll('.crew-arrival-toast').length,1);assert.equal(host.querySelector('.crew-detail h3')!.textContent,'Same name · You');
});
