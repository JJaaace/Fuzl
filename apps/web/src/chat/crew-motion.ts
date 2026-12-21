import {CREW_MOTION} from './crew-presentation';
/** Decorative, on-demand elements only. One burst owner cancels before restarting. */
export function crewBurst(node:HTMLElement,color:string,count:number=CREW_MOTION.particles){
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||!node.animate)return()=>{};
 const layer=document.createElement('span');layer.className='crew-burst';layer.setAttribute('aria-hidden','true');node.appendChild(layer);
 const animations:Animation[]=[];
 if(count>5){const ring=document.createElement('i');ring.className='crew-click-ring';ring.style.borderColor=color;layer.appendChild(ring);const animation=ring.animate([{transform:'scale(.75)',opacity:.8},{transform:'scale(1.5)',opacity:0}],{duration:CREW_MOTION.burst,easing:CREW_MOTION.ease,fill:'forwards'});animations.push(animation);void animation.finished.catch(()=>{});}
 for(let i=0;i<count;i++){
  const spark=document.createElement('i'),angle=(i/count)*Math.PI*2,reach=30+(i%3)*10;
  spark.className=i%3===0?'crew-particle is-star':'crew-particle';spark.style.background=color;spark.style.willChange='transform, opacity';layer.appendChild(spark);
  const dx=Math.cos(angle)*reach,dy=Math.sin(angle)*reach;
  const animation=spark.animate([{transform:'translate(0,0) scale(.3)',opacity:0},{transform:`translate(${dx*.3}px,${dy*.3}px) scale(1)`,opacity:.9,offset:.18},{transform:`translate(${dx}px,${dy+12}px) scale(.15)`,opacity:0}],{duration:CREW_MOTION.burst,easing:'cubic-bezier(.18,.6,.4,1)',fill:'forwards'});
  animations.push(animation);void animation.finished.catch(()=>{});
 }
 let removed=false;const cleanup=()=>{if(removed)return;removed=true;animations.forEach(a=>a.cancel());layer.remove();clearTimeout(timer);};
 const timer=setTimeout(cleanup,CREW_MOTION.burst+30);return cleanup;
}
