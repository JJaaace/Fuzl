import type { ChatMention } from '@fuzl/planning';

export function activeMention(text:string,caret:number){
  const match=/(^|\s)@([^@\n]{0,60})$/.exec(text.slice(0,caret));
  return match ? { start:caret-match[2].length-1, end:caret, query:match[2].toLowerCase() } : null;
}

export function moveMentions(mentions:ChatMention[],before:string,after:string){
  let start=0;
  while(start<before.length&&start<after.length&&before[start]===after[start])start++;
  let oldEnd=before.length,newEnd=after.length;
  while(oldEnd>start&&newEnd>start&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}
  const delta=newEnd-oldEnd;
  return mentions.flatMap(mention=>mention.end<=start?[mention]:mention.start>=oldEnd?
    [{...mention,start:mention.start+delta,end:mention.end+delta}]:[]);
}
export function fuzlCommand(text:string, mentions:ChatMention[]=[]){
  const match=/^\s*@fuzl(?:\s+(.*))?\s*$/is.exec(text);
  if(!match||mentions.some(mention=>mention.start===text.indexOf('@')))return null;
  const question=(match[1]??'').trim();
  const kind=/^(make|suggest|plan|any ideas)\b/i.test(question)?'plan':'question';
  return {question,kind} as const;
}
