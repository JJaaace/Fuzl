import { useEffect, useState } from 'react';

function Palm({ transform }: { transform: string }) {
  return <g transform={transform}>
    <path fill="#504329" d="M0 1C23-104 52-193 104-255l-9-7C34-204 10-109-14 1Z"/>
    <g className="invite-fronds">
      <path fill="#57583a" d="M100-254C64-299 4-293-45-269c60-12 101-1 145 15ZM100-254c-10-54 29-95 92-112-56 38-76 66-92 112ZM100-254c37-65 106-75 163-35-63-19-117-3-163 35Z"/>
      <path fill="#74714a" d="M100-254c-32-24-83-92-156-50 68-9 110 37 156 50ZM100-254c36-33 124-14 143 30-50-28-96-30-143-30Z"/>
      <path fill="#44472f" d="M100-254c-79-12-121 36-123 89 27-47 69-68 123-89ZM100-254c51-13 102 20 109 66-38-36-75-54-109-66Z"/>
    </g>
  </g>;
}

export default function InvitationScenery(){
  const [hidden,setHidden]=useState(()=>document.hidden);
  useEffect(()=>{
    const update=()=>setHidden(document.hidden);
    document.addEventListener('visibilitychange',update);
    return()=>document.removeEventListener('visibilitychange',update);
  },[]);
  return <svg className="invite-scenery" aria-hidden="true" data-paused={hidden} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice">
    <defs>
      <linearGradient id="invite-sky" x2="0" y2="1">
        <stop stopColor="#141412"/><stop offset=".55" stopColor="#211f19"/><stop offset="1" stopColor="#a65737"/>
      </linearGradient>
      <linearGradient id="invite-water" x2="0" y2="1">
        <stop stopColor="#382f29"/><stop offset="1" stopColor="#181c1a"/>
      </linearGradient>
    </defs>
    <path fill="url(#invite-sky)" d="M0 0h1440v647H0z"/>
    <circle cx="1108" cy="635" r="40" fill="#edac64"/>
    <path fill="#39312a" d="M0 654v-40l96-6 72 14 70 3 88 30Z"/>
    <path fill="url(#invite-water)" d="M0 648h1440v252H0z"/>
    <g stroke="#bc8350" strokeLinecap="round" opacity=".7">
      <path d="M1067 653h83m-92 8h105m-73 10h45m-95 12h136m-104 13h72m-114 13h72m20 0h83m-115 17h77"/>
      <path opacity=".4" d="M134 702h86m66 17h56m-187 30h145m940-28h91m-172 35h113"/>
    </g>
    <path fill="#6b5135" d="M0 900V797c238-66 469 66 744 38 293-30 428-96 696-65v130Z"/>
    <path fill="#94704a" d="M0 900v-59c291-46 480 61 804 18 224-29 459-110 636-31v72Z"/>
    <path fill="#3d402b" d="M0 900v-96c48-32 123-14 141 52-19-29-43-47-68-48 34 41 46 69 51 92Zm1440 0v-118c-91-10-156 65-160 118l42-1c12-32 38-56 68-63-18 25-32 51-33 64Z"/>
    <Palm transform="translate(16 883) scale(1.45)"/>
    <Palm transform="translate(1435 865) scale(-1.23 1.23)"/>
  </svg>;
}
