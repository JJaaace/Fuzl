import {useId,useRef,useState} from 'react';

export default function SplitCost({onDraft}:{onDraft:(text:string)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const heading=useId();
  const [kind,setKind]=useState<'estimate'|'bill'>('estimate');
  return <>
    <button type="button" className="quiet" onClick={()=>dialog.current?.showModal()}>Split costs</button>
    <dialog ref={dialog} className="chat-profile-dialog chat-split" aria-labelledby={heading}>
      <form onSubmit={event=>{
        event.preventDefault();
        const fields=new FormData(event.currentTarget);
        const cents=Math.round(Number(fields.get('total'))*100);
        const people=Number(fields.get('people'));
        if(!Number.isSafeInteger(cents)||cents<0||cents>10000000||!Number.isInteger(people)||people<1||people>20)return;
        const money=(value:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(value/100);
        const say=kind==='estimate'?'Estimated total':'Entered bill total';
        const each=Math.floor(cents/people);
        const remainder=cents%people;
        onDraft(`${say} is ${money(cents)} USD for ${people} ${people===1?'person':'people'}. ${remainder
          ?`${remainder} pay ${money(each+1)} and ${people-remainder} pay ${money(each)}.`
          :`An even split is ${money(each)} each.`}`);
        dialog.current?.close();
      }}>
        <h2 id={heading}>Split costs</h2>
        <label className="field">Amount type<select value={kind} onChange={event=>setKind(event.target.value as 'estimate'|'bill')}>
          <option value="estimate">Estimate</option><option value="bill">Actual bill I entered</option>
        </select></label>
        <label className="field">Total in USD<input name="total" required type="number" min={0} max={100000} step="0.01" inputMode="decimal"/></label>
        <label className="field">People splitting it<input name="people" required type="number" min={1} max={20} step={1} inputMode="numeric"/></label>
        <div className="actions">
          <button className="primary">Put in draft</button>
          <button type="button" className="quiet" onClick={()=>dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  </>;
}
