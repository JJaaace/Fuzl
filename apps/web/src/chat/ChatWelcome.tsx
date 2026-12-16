import { useId } from 'react';
import type { ThreadItem } from './client';
import Logo from '../ui/Logo';
import Icon from '../ui/Icon';

export default function ChatWelcome({ recent, onOpen, onCreate }: {
  recent?: ThreadItem; onOpen: (id: string) => void; onCreate?: () => void;
}) {
  const rock = useId(), path = useId();
  return <section className="chat-welcome welcome-garden">
    <div className="welcome-trails" aria-hidden="true"><svg viewBox="0 0 880 500" preserveAspectRatio="none">
      <g fill="none" stroke="#8e8250" strokeWidth="1">
        <path d="M-30 479C135 453 49 328 135 239S92 101 272 46M909 491C823 478 780 421 794 330S864 257 828 191 711 138 685 62"/>
        <path opacity=".45" d="M-15 465c165 6 196-99 302-51s131 90 267 61 203-99 335-46M-18 488c151 4 191-78 291-43s121 78 270 56 207-84 353-46"/>
      </g><g fill="#726a3e">
        <path d="M104 279q-29-11-39-34 30 3 39 34m9-22q2-34 29-38-6 29-29 38M146 174q-19-19-11-42 19 19 11 42m4-23q13-28 37-28-10 21-37 28M773 124q32-22 40-9-13 18-40 9m49 53q-34-4-52-22 33-7 52 22m-25 149q-13-28-38-31 10 25 38 31m-4 19q18-20 39-18-9 19-39 18"/>
      </g><g className="welcome-buds" fill="#ffd36a"><circle cx="64" cy="352" r="3"/><circle cx="166" cy="115" r="4"/><circle cx="836" cy="263" r="3"/><circle cx="736" cy="110" r="2"/><circle cx="811" cy="370" r="3"/></g>
    </svg></div>
    <div className="welcome-landscape" aria-hidden="true">
      <div className="welcome-mascot"><Logo size={84}/></div>
      <svg viewBox="0 0 420 180">
        <defs><linearGradient id={rock} x2="0" y2="1"><stop stopColor="#655039"/><stop offset="1" stopColor="#2f231b"/></linearGradient>
          <linearGradient id={path}><stop stopColor="#c18332"/><stop offset="1" stopColor="#ffd36a"/></linearGradient></defs>
        <path d="M37 88 108 51 209 47 318 54 387 91 334 138 250 168 163 166 84 133Z" fill={`url(#${rock})`}/>
        <path d="M37 88q30-24 81-26 36-26 94-12 43-10 83 5 44 5 92 36l-59 22-64 14-84-6-83-9Z" fill="#5f6137"/>
        <path d="M37 88q66 7 116-12l68-21 52 15q39 20 114 21l-53 19-107 16-85-8-63-11Z" fill="#747343"/>
        <path d="M220 58q-58 14-13 22t14 18q-34 9-42 25l32 2q2-11 27-21 29-13-23-26-22-7 31-18Z" fill={`url(#${path})`}/>
        <g fill="none" stroke="#9a9150" strokeWidth="2"><path d="M118 87q-3-27-17-44m17 44q4-34 19-43m179 54q9-28 28-37m-27 36q-2-27-13-38"/></g>
        <g className="welcome-buds"><circle cx="101" cy="42" r="4" fill="#ff944d"/><circle cx="138" cy="43" r="4" fill="#ffd36a"/><circle cx="344" cy="59" r="4" fill="#ff944d"/><circle cx="304" cy="56" r="4" fill="#ffd36a"/></g>
        <path d="m71 91 21-12 17 7 13 10-30 5Zm250 10 12-10 15-3 18 13-32 6Z" fill="#9c875c"/>
      </svg>
    </div>
    <h1>{recent ? 'Where are we going next?' : 'Good plans start with your people.'}</h1>
    <p>{recent ? 'Open a chat or start something new.' : onCreate ? 'Bring your friends. Fuzl can help with the rest.' : 'Open an invitation to join your friends.'}</p>
    {onCreate && <button className="primary fuse-action" onClick={onCreate}><Icon name="plus"/> {recent ? 'New chat' : 'Start a chat'}</button>}
    {recent && <button className="quiet recent-chat" onClick={() => onOpen(recent.id)}>Continue {recent.title} <Icon name="arrow"/></button>}
  </section>;
}
