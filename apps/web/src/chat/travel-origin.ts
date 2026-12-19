import { routeOriginSchema, chatTravelModeSchema } from '@fuzl/planning';
import type { RouteOrigin, ChatTravelMode } from '@fuzl/planning';

export const LOCATION_OPTIONS:PositionOptions={enableHighAccuracy:true,timeout:10000,maximumAge:0};
export function currentStartingPoint(geo:Pick<Geolocation,'getCurrentPosition'>|undefined=navigator.geolocation):Promise<RouteOrigin>{
  return new Promise((resolve,reject)=>{
    if(!geo){reject(new Error('Location is unavailable here. Enter a starting point manually.'));return;}
    try{geo.getCurrentPosition(position=>{
      const now=Date.now();
      // Some WebKit runtimes expose the snapshot time in microseconds. Only
      // normalize when that conversion yields a plausibly recent snapshot.
      const rawTime=position.timestamp;
      const at=rawTime>now+60000&&rawTime/1000>=now-300000&&rawTime/1000<=now+60000?rawTime/1000:rawTime;
      const parsed=routeOriginSchema.safeParse({kind:'location',lat:position.coords.latitude,lon:position.coords.longitude,accuracy:position.coords.accuracy});
      if(!parsed.success||!Number.isFinite(at)||now-at>300000||at>now+60000){reject(new Error('The location snapshot is unavailable or out of date. Refresh it or enter a starting point manually.'));return;}
      if(position.coords.accuracy>10000){reject(new Error('Your device location is too approximate for a useful route. Refresh it or enter a ZIP, neighborhood or address.'));return;}
      resolve(parsed.data);
    },error=>reject(new Error(error.code===1?'Location permission was denied. Enter a starting point manually or change your browser permission.'
      :error.code===3?'Finding your location timed out. Try again or enter a starting point manually.'
      :'Your location is unavailable. Enter a starting point manually.')),LOCATION_OPTIONS);}catch{reject(new Error('Location is unavailable here. Enter a starting point manually.'));}
  });
}
export function readStartingPoint(memberId:string):{origin:RouteOrigin;mode:ChatTravelMode}|null{
  try{
    const stored=JSON.parse(sessionStorage.getItem(`fuzl-chat-origin-${memberId}`)??'null');
    if(!stored)return null;
    const origin=routeOriginSchema.safeParse(stored.origin??{kind:'zip',text:stored.zip});
    const mode=chatTravelModeSchema.safeParse(stored.mode??'drive');
    return origin.success&&mode.success?{origin:origin.data,mode:mode.data}:null;
  }catch{return null;}
}
export function rememberStartingPoint(memberId:string,origin:RouteOrigin,mode:ChatTravelMode,remember:boolean){
  try{const key=`fuzl-chat-origin-${memberId}`;if(remember)sessionStorage.setItem(key,JSON.stringify({origin,mode}));else sessionStorage.removeItem(key);}catch{/* Remembering is optional; routing can still work. */}
}
