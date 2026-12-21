export const personPalette=['#e8bc7c','#d6afa0','#e2a38a','#d8ce91','#a7c4b2','#c5afd0','#a6c4d7','#94c5bd'];
const accents=personPalette;
export function personAccent(id:string) {let hash=2166136261;for(const char of id){hash^=char.codePointAt(0)!;hash=Math.imul(hash,16777619);}return accents[(hash>>>0)%accents.length];}
export function peopleColumns(count:number) {return count<=1?1:count===2||count===4?2:3;}
