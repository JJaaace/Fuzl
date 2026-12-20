import type {AvailabilityReview,ChatThread} from '@fuzl/planning';
import {localClock} from './ChatDetails';
const friendlyDate=(date:string)=>new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
/** Only source-linked shared schedule fields enter this view. No private limits/origins. */
export default function AvailabilityConflict({items,thread,onPeople,onChat}:{items:AvailabilityReview;thread:ChatThread;onPeople?:()=>void;onChat?:()=>void}){
 const people=[...new Set(items.map(item=>item.participantId))];
 return <section className="chat-availability-conflict" aria-label="Availability to review">
   <h3>Whose availability differs</h3><ul>{people.map(id=>{
     const members=id?thread.members.filter(member=>(member.planningParticipantId??member.id)===id):[];
     const rows=items.filter(item=>item.participantId===id);
     return <li key={id??'group'}><strong>{members.length?members.map(m=>m.name).join(' / '):id?'Unmapped participant':'Group proposal'}</strong>
       {members.map(member=><small key={member.id}>{members.length>1?member.name+' · ':''}{member.role==='organizer'?'Organizer':'Member'} · {member.identity==='guest'?'Browser guest':'Signed-in account'}{members.length>1?' · explicitly linked identity':''}</small>)}
       <ul>{rows.map(row=><li key={row.factId}>{row.dates.length?row.dates.map(date=>friendlyDate(date.date)+(date.assumedYear?' · year proposed':'')).join(' / '):'Exact date unknown'} · {row.start&&row.end?`${localClock(row.start)}–${localClock(row.end)}`:row.end?`Until ${localClock(row.end)}`:row.start?`From ${localClock(row.start)}`:'Time unknown'}
         <small>{row.strength==='firm'?'Firm':row.strength==='flexible'?'Flexible':'Firmness unknown'} · {row.status==='tentative'?'Tentative':row.status==='confirmed'&&row.reviewed?'Reviewed availability':'Source claim · needs review'}{row.moreDates?' · More dates in sources':''}</small>
       </li>)}</ul></li>;
   })}</ul>
   <p>Each person can update their own availability in Chat. The organizer can review People and the intended roster. A matching name does not identify the same person; nobody is removed or merged automatically.</p>
   <div>{onPeople&&<button type="button" className="primary" onClick={onPeople}>Review people</button>}{onChat&&<button type="button" className="quiet" onClick={onChat}>Update my availability in Chat</button>}</div>
 </section>;
}
