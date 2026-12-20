import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentStartingPoint, LOCATION_OPTIONS, LOCATION_WAIT_MS } from './travel-origin';

const position=(accuracy=20,at=Date.now())=>({coords:{latitude:42.412345,longitude:-71.112345,accuracy},timestamp:at}) as GeolocationPosition;
test('current location is one deliberate snapshot preserving reported accuracy, with no movement tracking',async()=>{
  let calls=0;
  const origin=await currentStartingPoint({getCurrentPosition(success,_error,options){calls++;assert.deepEqual(options,LOCATION_OPTIONS);success(position(1500));}});
  assert.deepEqual(origin,{kind:'location',lat:42.412345,lon:-71.112345,accuracy:1500});
  assert.equal(calls,1);assert.equal(LOCATION_OPTIONS.maximumAge,0);
});
test('permission denial, unavailable location and timeout offer manual fallback without leaking browser errors',async()=>{
  for(const [code,text] of [[1,/permission was denied/],[2,/location is unavailable/],[3,/timed out/]] as const){
    await assert.rejects(currentStartingPoint({getCurrentPosition(_success,error){error!({code,message:'PRIVATE DEVICE DATA'} as GeolocationPositionError);}}),text);
  }
});
test('very low accuracy and old/invalid snapshots stop before routing',async()=>{
  for(const value of [position(15000),position(20,Date.now()-300001),{...position(),coords:{...position().coords,latitude:NaN}} as GeolocationPosition]){
    await assert.rejects(currentStartingPoint({getCurrentPosition(success){success(value);}}),/approximate|out of date/);
  }
});

test('synchronous location policy failures use a safe manual fallback',async()=>{
  await assert.rejects(currentStartingPoint({getCurrentPosition(){throw new Error('PRIVATE DEVICE DATA');}}),/^Error: Location is unavailable here\. Enter a starting point manually\.$/);
});

test('WebKit microsecond snapshot timestamps normalize only when plausibly recent',async()=>{
  const value=await currentStartingPoint({getCurrentPosition(success){success(position(35,Date.now()*1000));}});
  assert.equal(value.kind,'location');
  await assert.rejects(currentStartingPoint({getCurrentPosition(success){success(position(35,(Date.now()-600000)*1000));}}),/out of date/);
});


test('a silent browser callback times out independently; late positions and cancellation cannot revive it',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let callback:PositionCallback|undefined;
  const value=currentStartingPoint({getCurrentPosition(success){callback=success;}});
  const rejected=assert.rejects(value,/browser did not return a usable location/);
  t.mock.timers.tick(LOCATION_WAIT_MS);await rejected;callback!(position());
  const controller=new AbortController(),cancelled=currentStartingPoint({getCurrentPosition(success){callback=success;}},controller.signal);
  const aborted=assert.rejects(cancelled,{name:'AbortError'});controller.abort();await aborted;callback!(position());
});
