import { useId } from 'react';

// Original decorative scenery. Shared by the lens and page; never venue evidence.
export default function OasisScene({className='',quiet=false}:{className?:string;quiet?:boolean}){
  const id=useId().replaceAll(':','');
  return <svg className={`oasis-scene ${className}`} viewBox="0 0 1200 760" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={`${id}-sky`} x2="0" y2="1"><stop stopColor="#272335"/><stop offset=".48" stopColor="#a45642"/><stop offset=".8" stopColor="#f2ad68"/><stop offset="1" stopColor="#f5d595"/></linearGradient>
      <linearGradient id={`${id}-pool`} x2="0" y2="1"><stop stopColor="#477c76"/><stop offset=".5" stopColor="#254d4d"/><stop offset="1" stopColor="#111d22"/></linearGradient>
      <linearGradient id={`${id}-fall`} x2="1" y2="1"><stop stopColor="#f2ead1"/><stop offset=".5" stopColor="#a1d0c5"/><stop offset="1" stopColor="#5c9a9e"/></linearGradient>
      <radialGradient id={`${id}-sun`}><stop stopColor="#ffda8e" stopOpacity=".7"/><stop offset="1" stopColor="#f5aa65" stopOpacity="0"/></radialGradient>
    </defs>
    <path fill={`url(#${id}-sky)`} d="M0 0H1200V490H0Z"/>
    <circle cx="1000" cy="265" r="205" fill={`url(#${id}-sun)`}/><circle cx="1000" cy="265" r="64" fill="#ffdda0"/>
    <path d="M0 285 130 227 213 269 335 187 468 278 577 223 717 293 831 230 953 312 1106 240 1200 282V510H0Z" fill="#79616b"/>
    <path d="M0 338 152 276 290 322 401 275 544 354 711 290 835 353 979 313 1200 366V534H0Z" fill="#4e414d"/>
    <path d="M0 399 148 339 279 390 448 346 583 413 778 354 915 400 1061 369 1200 416V550H0Z" fill="#30353c"/>
    <g transform="translate(1060 410)" fill="#3e4b36"><path d="M-5 52q-13-83 6-136h7q-17 76 2 136Z"/><path d="M4-82q-47-44-75-7 37-12 69 15-65-11-76 26 40-27 76-20-26-53 6-65-5 33 0 53 31-39 64-21-35 5-61 28 52-17 72 12-45-10-71-4 33 10 41 36-24-16-43-21Z"/></g>
    <path d="M0 451Q280 411 593 451T1200 453V760H0Z" fill={`url(#${id}-pool)`}/>
    <path d="M15 453 58 107 180 94 229 453Z" fill="#302a35"/><path d="m180 94 49 359h-55L145 97Z" fill="#443b46"/>
    <path d="m89 104 51-5 17 353H81Z" fill={`url(#${id}-fall)`}/>
    <g className={quiet?'':'oasis-waterlight'} fill="none" stroke="#e1efda" strokeOpacity=".45" strokeLinecap="round">
      <path d="M101 113 99 435M132 106l11 328" strokeWidth="4"/><path d="M61 465q61-15 128 0M53 475q89-13 153 0" strokeWidth="2"/>
      <ellipse cx="137" cy="458" rx="79" ry="13" fill="#d9e7ce" fillOpacity=".2" stroke="none"/>
      <path d="M813 472q138-8 279 0M872 485q84-6 165 0M354 583q163-8 313 0M127 674q129-7 212 0"/>
    </g>
    <path d="M0 658q91-69 200-41l122 78 155 65H0ZM1200 620q-145-17-218 56l-75 84h293Z" fill="#171f23"/>
    <g fill="none" stroke="#73734b" strokeWidth="3" strokeLinecap="round"><path d="M-8 0Q69 57 46 135T98 277M1208 0q-86 49-70 138t-71 149"/></g>
    <g fill="#656d42">
      <path d="M42 81Q-8 66 3 43q33 0 39 38m9 37q52-40 60-14-14 33-60 14m-9 39q-46 7-40-23 28-14 40 23m17 48q49-31 54-7-24 30-54 7m1079-120q49-24 41-48-32 2-41 48m-2 45q-56-40-59-12 23 27 59 12m-5 43q49-13 43-38-32-3-43 38m-22 61q-46-30-48-4 19 27 48 4"/>
    </g>
    <g fill="#363f2d"><path d="M32 716q46-74 89-115-14 61-89 115m9-25q-29-54-41-45 3 28 41 45m1052 11q-3-70 40-121 17 62-40 121m16-25q60-51 87-28-20 37-87 28"/></g>
    <g fill="#ffcf78" opacity=".65"><circle cx="264" cy="185" r="1.6"/><circle cx="603" cy="119" r="1.3"/><circle cx="883" cy="91" r="1.4"/><circle cx="58" cy="571" r="1.7"/><circle cx="1104" cy="546" r="1.6"/></g>
  </svg>;
}
