import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import PlanExperience from './PlanExperience';
import {introSeen,markIntroSeen} from './PlanIntro';
GlobalRegistrator.register({url:'http://127.0.0.1:5173',settings:{enableJavaScriptEvaluation:false,disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const {act}=await import('react'),{createRoot}=await import('react-dom/client');
after(()=>GlobalRegistrator.unregister());
const settle=()=>new Promise<void>(resolve=>setTimeout(resolve,35));
function content(key?:string,active=true,fresh=true){return <PlanExperience optionsKey={key} active={active} fresh={fresh}><section className="chat-venue-compare" data-confirmed="false"><h2 tabIndex={-1}>New options</h2><button>Existing voting control</button></section></PlanExperience>;}
async function mount(t:import('node:test').TestContext){const host=document.body.appendChild(document.createElement('div'));host.id='root';const root=createRoot(host);sessionStorage.clear();t.after(async()=>{await act(async()=>root.unmount());host.remove();sessionStorage.clear();});return {host,root};}
test('new options reveal only when visible; cards remain interactive, no overlay and no provider calls',async t=>{
 const {host,root}=await mount(t);let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('No network');});
 await act(async()=>{root.render(content('new',false));await settle();});assert.equal(introSeen('new'),false);
 await act(async()=>{root.render(content('new'));await settle();});
 assert.equal(document.querySelector('.plan-intro'),null);assert.equal(host.inert,false);
 assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'true');assert.equal(document.activeElement?.textContent,'New options');assert.ok(introSeen('new'));
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1050));});assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'false');
 for(const active of [false,true])await act(async()=>{root.render(content('new',active));await settle();});
 assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'false');assert.equal(calls,0);
 await act(async()=>{root.render(content('second'));await settle();});assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'true');
 await act(async()=>{root.render(content(undefined));await settle();});assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'false','A new error/conflict must cancel an in-progress old reveal');
});
test('reloads, empty/error/conflict results never play a success reveal',async t=>{
 const {host,root}=await mount(t);
 await act(async()=>{root.render(content('stored',true,false));await settle();});assert.equal(introSeen('stored'),false);assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'false');
 await act(async()=>{root.render(content(undefined));await settle();});assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'false');assert.equal(document.querySelector('.plan-intro'),null);
});
test('manual binocular replay retains skip, Escape, focus and inert cleanup',async t=>{
 const {host,root}=await mount(t);await act(async()=>{root.render(content('replay',true,false));await settle();});
 await act(async()=>{document.querySelector<HTMLButtonElement>('.plan-view-menu button')!.click();await settle();});
 assert.ok(document.querySelector('.plan-intro'));assert.ok(host.inert);
 await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await settle();});
 assert.equal(document.querySelector('.plan-intro'),null);assert.equal(host.inert,false);assert.equal(document.activeElement?.textContent,'New options');
});
test('reduced motion keeps readable immediate options; denied storage never breaks the page',async t=>{
 const match=window.matchMedia('(prefers-reduced-motion: reduce)');Object.defineProperty(match,'matches',{value:true});t.mock.method(window,'matchMedia',()=>match);
 const {host,root}=await mount(t);await act(async()=>{root.render(content('reduced'));await settle();});await act(async()=>{await settle();});
 assert.equal(document.querySelector('.plan-intro'),null);assert.equal(host.querySelector('.plan-oasis')?.getAttribute('data-reveal'),'false');assert.equal(document.activeElement?.textContent,'New options');assert.ok(introSeen('reduced'));
 t.mock.method(sessionStorage,'getItem',()=>{throw Error('Storage unavailable');});t.mock.method(sessionStorage,'setItem',()=>{throw Error('Storage unavailable');});assert.equal(introSeen('denied'),false);assert.doesNotThrow(()=>markIntroSeen('denied'));
});
