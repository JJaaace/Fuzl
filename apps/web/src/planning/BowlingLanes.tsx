import { useId } from 'react';

export default function BowlingLanes() {
  const wall = useId(), lane = useId(), light = useId(), pin = useId();
  return <svg viewBox="0 0 460 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="bowling-lanes">
    <defs>
      <linearGradient id={wall} x2="0" y2="1"><stop stopColor="#21140e"/><stop offset=".7" stopColor="#572c19"/><stop offset="1" stopColor="#241711"/></linearGradient>
      <linearGradient id={lane} x2="0" y2="1"><stop stopColor="#734023"/><stop offset=".52" stopColor="#ab6635"/><stop offset="1" stopColor="#4b291c"/></linearGradient>
      <radialGradient id={light}><stop stopColor="#ffba60" stopOpacity=".5"/><stop offset="1" stopColor="#ff8f3e" stopOpacity="0"/></radialGradient>
      <path id={pin} d="M0 0q-3 0-3 4l1 7q-5 8-3 13 5 4 10 0 2-5-3-13l1-7Q3 0 0 0Z"/>
    </defs>
    <path d="M0 0h460v360H0z" fill={`url(#${wall})`}/>
    <ellipse cx="279" cy="138" rx="205" ry="143" fill={`url(#${light})`}/>
    <path d="M0 40 156 14h304M0 62l151-28h309M0 40v117m32-104v93m37-101v94m38-101v93" fill="none" stroke="#17100d" strokeWidth="7" opacity=".65"/>
    <path d="M145 177v-31q0-57 54-57h120q52 0 52 56v25m12 0v-19q0-52 52-52h25" fill="none" stroke="#e08039" strokeWidth="6" opacity=".55"/>
    <path d="M145 177v-31q0-57 54-57h120q52 0 52 56v25m12 0v-19q0-52 52-52h25" fill="none" stroke="#ffd491" strokeWidth="2"/>
    <path d="M128 173h332v58H128z" fill="#191210"/>
    <path d="M146 210h314v150H39z" fill={`url(#${lane})`}/>
    <path d="M154 210 64 360m109-150L107 360m83-150-39 150m56-150-8 150m27-150 20 150m-2-150 50 150m-32-150 83 150m-65-150 117 150M310 210l146 150" fill="none" stroke="#deb081" strokeWidth="1" opacity=".25"/>
    <path d="M296 208 420 360h-19L287 208m79 0 94 81v24l-104-105M139 209h9L61 360H45Z" fill="#251712"/>
    <g fill="#f3dfc0">{[166,181,196,211,226,250,266,283,327,344,361,415,433,448].map((x,i)=><g key={x} transform={`translate(${x} ${186 + i%3*3})`}><use href={`#${pin}`}/><path d="M-3 8h6v3h-6z" fill="#9e3d2d"/></g>)}</g>
    <path d="M0 265q36-21 76 9 18 14 35 86H0Z" fill="#211711"/>
    <circle cx="55" cy="317" r="40" fill="#5b3327"/><circle cx="30" cy="346" r="34" fill="#994b28"/>
    <path d="M12 333q13-16 32-15m-3-35q14-5 27 5" fill="none" stroke="#f2a962" strokeOpacity=".7" strokeWidth="4" strokeLinecap="round"/>
  </svg>;
}
