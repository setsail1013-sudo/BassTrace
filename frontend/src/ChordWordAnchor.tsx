import { useState } from 'react';
import type { Project } from './music';
import { atWord, changeFinalMark, documentLyrics, resolvedSheet } from './final-sheet';

export function ChordWordAnchor({p,eventId,onPick}:{
  p:Project; eventId:string; onPick:(update:(current:Project)=>Project)=>void;
}) {
  const mark=resolvedSheet(p).marks.find(m=>m.eventId===eventId);
  const lines=documentLyrics(p).filter(l=>l.text.trim());
  const [selected,setSelected]=useState<string|null>(null);
  if(!mark||!lines.length)return null;
  const nearest=lines.find(l=>!l.timePending && mark.time!=null && l.end>mark.time);
  const line=lines.find(l=>l.id===(selected??mark.lyricId))??nearest??lines[0];
  function choose(offset:number) {
    onPick(current=>{
      const event=resolvedSheet(current).marks.find(m=>m.eventId===eventId);
      const lyric=current.lyrics.find(l=>l.id===line.id && l.text===line.text);
      return event && lyric ? changeFinalMark(current,event,atWord(event,lyric,offset)) : current;
    });
  }
  return <section className="chord-word-anchor" aria-label="关联和弦与歌词">
    <label>印刷字位<select aria-label="选择对应的歌词句" value={line.id} onChange={e=>setSelected(e.target.value)}>
      {lines.map((l,i)=><option key={l.id} value={l.id}>{i+1} · {l.text}</option>)}
    </select></label>
    <div className="word-choices">{Array.from(line.text).map((char,offset)=>
      <button type="button" key={offset} disabled={!char.trim()} aria-label={'印在「'+char+'」上'} aria-pressed={mark.lyricId===line.id && mark.offset===offset}
        onClick={()=>choose(offset)}>{char===' '?'␣':char}</button>)}</div>
  </section>;
}
