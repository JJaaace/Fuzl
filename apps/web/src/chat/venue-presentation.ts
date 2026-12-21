import { moneyText, venueWindow } from '@fuzl/planning';
import type { ChatVenueResults } from '@fuzl/planning';
import { localClock, zoneName } from './ChatDetails';
export type VenueOption=ChatVenueResults['options'][number];
export const activityLabels={any:'Outing',bowling:'Bowling',cafe:'Coffee or dessert',restaurant:'Food',museum:'Museum',park:'Park',gallery:'Art gallery','arts-centre':'Arts centre',cinema:'Cinema',arcade:'Arcade','escape-room':'Escape room',aquarium:'Aquarium',planetarium:'Planetarium',climbing:'Climbing'};
export function whenLabel(venue:VenueOption,result:ChatVenueResults){
  const {date,start,end}=result.query;
  const window=venue.effectiveAddress&&!venue.checks.some(check=>check.kind==='address'&&check.status!=='fits')
    ?venueWindow(date,start,end,result.timeZone,venue.candidate.timeZone??null):null;
  return formatWindow(window?.date??date,window?.start??start,window?.end??end,window?.timeZone??result.timeZone);
}
function formatWindow(date:string,start:string,end:string|null,timeZone:string){
  const day=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
  return `${day} · ${localClock(start)}${end?'–'+localClock(end):''} · ${zoneName(timeZone)}`;
}
export function sharedWhenLabel(result:ChatVenueResults){return formatWindow(result.query.date,result.query.start,result.query.end,result.timeZone);}

export function costLabel(item:VenueOption){
  const p=item.candidate.price;
  if(p.amount===null)return 'Cost unknown';
  const amount=p.currency?moneyText(p.amount,p.currency):String(p.amount);
  if(!p.currency)return `${amount} · confirm currency${p.basis==='per-person'?' /person':''}`;
  if(p.basis!=='per-person')return `${amount} listed${p.basis==='group'?' for the group':''} · per-person cost unknown`;
  if(p.coverage==='admission-only')return `${amount} admission · other costs unknown`;
  return p.coverage==='total'?`${amount}/person`:`Est. ${amount}/person · total not verified`;
}
export function shortAddress(item:VenueOption){
  const full=item.visitor?.address??item.effectiveAddress??item.candidate.address;
  if(!full)return 'Address not provided';
  const parts=full.split(',').map(value=>value.trim());
  if(parts[0].toLowerCase()===item.candidate.name.toLowerCase())parts.shift();
  return parts.slice(0,2).join(', ');
}
export function fitReason(item:VenueOption){
  if(/^(Matches the activity and search area\.?|Matches the requested .+; remaining checks are below\.|Still needs checking\.?|A listed fixture activity; remaining checks are unresolved\.|A listed venue within the search area\.)$/i.test(item.reason))return '';
  return item.reason;
}
// Present the existing checks; never reinterpret unknowns as a verified fit.
export function visibleChecks(item:VenueOption){
  const labels:string[]=[];
  for(const check of item.checks){
    if(check.status==='fits')continue;
    if(check.status==='does-not-fit')labels.push(check.kind==='budget'||check.kind==='private-budget'?'Exceeds a firm spending limit':check.kind==='timing'?'Conflicts with the required time or hours':check.kind==='travel'?'Conflicts with a firm travel check':check.kind==='booking'?'Booking unavailable for this time':check.detail);
    else if(check.kind==='address')labels.push('Address needs checking');
    else if(check.kind==='timing')labels.push(/hours|zone|DST/i.test(check.detail)?'Hours for this date not verified':'Availability still needs confirmation');
    else if(check.kind==='booking')labels.push(/reservation is required/i.test(check.detail)?'Reservation required · availability unknown':'Booking availability not verified');
    else if(check.kind==='budget'&&/disagree/i.test(check.detail))labels.push('Price sources disagree');
    else if(check.kind==='budget'&&/spending|budget/i.test(check.detail))labels.push('Group budget fit not verified');
    else if(check.kind==='private-budget')labels.push('Private budget fit not verified');
    else if(check.blocking||/^(Indoor activity|Age restrictions)/.test(check.detail))labels.push(check.detail);
  }
  return [...new Set(labels)];
}
