import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { fuseRestColors, mascotColors, mascotGeometry } from '../ui/brand';

export const thinkingClock=performance.now.bind(performance);

const TYPING_MS = 900;
const TYPING_DOT_MS = 150;
const IGNITION_STEP_MS = 250;
const PLAN_CYCLE_MS = 4000;
const MINIMUM_PLAN_MS = 1500;
const POP_MS = 420;
const PARTICLE_MS = 600;
const SLOW_MS = 12000;
const REVEAL_STAGGER_MS = 80;
const PARTICLE_COUNT = 18;
const FUSE_COLORS = ['#FF4D3D', '#FF8A2B', '#FFD23F'] as const;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export type ThinkingPhase = 'thinking' | 'pending' | 'success' | 'error' | 'cancelled';

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia(REDUCED_MOTION).matches);
  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION);
    const change = () => setReduced(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return reduced;
}

function Particles() {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = container.current;
    if (!root || typeof Element.prototype.animate !== 'function') return;
    const animations = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
      const particle = document.createElement('span');
      particle.className = i % 4 === 0 ? 'fuzl-particle star' : 'fuzl-particle';
      particle.style.backgroundColor = FUSE_COLORS[i % FUSE_COLORS.length];
      root.append(particle);
      const angle = i * 2 * Math.PI / PARTICLE_COUNT;
      const distance = 32 + (i * 17 % 49);
      const direction = Math.cos(angle);
      const x = direction * distance * (direction < 0 ? .34 : 1), y = Math.sin(angle) * distance;
      const animation = particle.animate([
        { transform: 'translate(0,0) scale(.65)', opacity: 0.95 },
        { transform: 'translate(' + x * .72 + 'px,' + y * .72 + 'px) scale(1)', opacity: 0.8, offset: .42 },
        { transform: 'translate(' + x + 'px,' + (y + 18) + 'px) scale(.18)', opacity: 0 },
      ], { duration: PARTICLE_MS, easing: 'cubic-bezier(.18,.5,.4,1)', fill: 'both' });
      void animation.finished.catch(() => { /* Navigation can cancel an active burst. */ });
      animation.onfinish = () => particle.remove();
      return animation;
    });
    return () => { animations.forEach(animation => animation.cancel()); root.replaceChildren(); };
  }, []);
  return <div ref={container} aria-hidden="true" className="fuzl-particles"/>;
}

function ThinkingMark({ look }: { look: string }) {
  const shape = mascotGeometry.spark, { cap } = shape;
  return <svg className={'fuzl-thinking-mark ' + look} viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
    <g className="thinking-body" fill={mascotColors.body}>
      <path d={shape.fuse} fill="none" stroke={mascotColors.body} strokeWidth="3.2" strokeLinecap="round"/>
      <rect x={cap.x} y={cap.y} width={cap.width} height={cap.height} rx="3" transform={`rotate(${cap.rotation} ${cap.x + cap.width / 2} ${cap.y + cap.height / 2})`}/>
      <circle cx={shape.cx} cy={shape.cy} r={shape.radius}/>
      <path className="thinking-smile" d={shape.smile} fill={mascotColors.smile}/>
      <path className="thinking-flat" d="M29 44H49" stroke={mascotColors.smile} strokeWidth="3" strokeLinecap="round"/>
    </g>
    {shape.dots.map((dot, i) => <g key={dot.x} style={{ '--dot-index': i, '--ignite-color': FUSE_COLORS[i] } as CSSProperties}>
      <circle className="thinking-dot" cx={dot.x} cy={dot.y} r={dot.radius} fill={fuseRestColors[i]}/>
      <circle className="thinking-ember" cx={dot.x} cy={dot.y} r={dot.radius} fill={FUSE_COLORS[i]}/>
      <path className="thinking-spark" d={`M${dot.x - 4} ${dot.y}h8M${dot.x} ${dot.y - 4}v8`} stroke={FUSE_COLORS[i]} strokeWidth="1.5" strokeLinecap="round"/>
    </g>)}
  </svg>;
}

export default function FuzlThinking({ phase, startedAt, planning, madePlan, errorLabel, recovery, children }: {
  phase: ThinkingPhase; startedAt: number; planning: boolean; madePlan: boolean; errorLabel?: string; recovery?: ReactNode; children?: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [slow, setSlow] = useState(false);
  const [popped, setPopped] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [burst, setBurst] = useState(false);
  const waiting = phase === 'thinking' || phase === 'pending';
  useEffect(() => {
    if (!waiting || !planning) return;
    const timer = window.setTimeout(() => setSlow(true), Math.max(0, SLOW_MS - (performance.now() - startedAt)));
    return () => window.clearTimeout(timer);
  }, [waiting, planning, startedAt]);
  useEffect(() => {
    if (phase !== 'success' || !planning || reduced) return;
    const remaining = Math.max(0, MINIMUM_PLAN_MS - (performance.now() - startedAt));
    const pop = window.setTimeout(() => { setPopped(true); setBurst(true); }, remaining);
    const reveal = window.setTimeout(() => setRevealed(true), remaining + POP_MS);
    const clean = window.setTimeout(() => setBurst(false), remaining + PARTICLE_MS);
    return () => { window.clearTimeout(pop); window.clearTimeout(reveal); window.clearTimeout(clean); };
  }, [phase, planning, reduced, startedAt]);

  const showReply = phase === 'success' && (!planning || reduced || revealed);
  const showPop = phase === 'success' && planning && !reduced && popped;
  const live = useRef<HTMLSpanElement>(null);
  const label = phase === 'error' ? (errorLabel ?? 'Planning stopped. Check the request details.')
    : phase === 'cancelled' ? 'Request cancelled.'
    : phase === 'pending' ? 'Waiting for the original request…'
    : slow && waiting ? 'Taking longer than usual…'
    : planning ? 'Fuzl is planning…' : 'Fuzl is typing…';
  const announcement = showReply ? (madePlan ? 'Fuzl made a plan' : 'Fuzl replied')
    : waiting || phase === 'success' ? label.replace('…', '') : label;
  useEffect(() => {
    const frame = requestAnimationFrame(() => { if (live.current) live.current.textContent = announcement; });
    return () => cancelAnimationFrame(frame);
  }, [announcement]);
  const look = showPop ? 'popping' : phase === 'error' ? 'fizzled' : waiting || phase === 'success' ? (planning ? 'igniting' : 'typing') : '';
  return <div className={`fuzl-turn phase-${showReply ? 'success' : phase === 'success' ? 'thinking' : phase}`} style={{
      '--typing-ms': TYPING_MS+'ms', '--typing-dot-ms': TYPING_DOT_MS+'ms',
      '--ignite-step-ms': IGNITION_STEP_MS+'ms', '--plan-cycle-ms': PLAN_CYCLE_MS+'ms',
      '--pop-ms': POP_MS+'ms', '--reveal-stagger-ms': REVEAL_STAGGER_MS+'ms',
    } as CSSProperties}>
    <span ref={live} className="fuzl-announcement" aria-live="polite" aria-atomic="true"/>
    {(!showReply || showPop) && <div className={'fuzl-turn-indicator' + (showReply ? ' after-pop' : '')}>
      <div className="fuzl-mark-stage">
        <ThinkingMark look={look}/>
        {showPop && burst && <><span className="fuzl-flash" aria-hidden="true"/><span className="fuzl-pop-ring" aria-hidden="true"/><Particles/></>}
        {phase === 'error' && !reduced && <span className="fuzl-smoke" aria-hidden="true"/>}
      </div>
      {!showReply && !showPop && <span aria-hidden="true">{label}</span>}
      {!showReply && recovery}
    </div>}
    {showReply && <div className={`fuzl-reveal ${planning ? 'plan-reveal' : ''}`}>{children}</div>}
  </div>;
}
