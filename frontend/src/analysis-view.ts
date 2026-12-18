import { chordTime,positionChord,type BassEvent,type Project } from './music';

/** Merge a finished job with edits still in the local autosave buffer. */
export function mergeAnalysisView(current:Project,incoming:Project,base:Project):Project {
  const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
  const next:Project={...incoming};
  const fields=['title','artist','key','originalKey','sections','lyricsOriginal','manualFills','notes','markers','scoreStyle','topTrack','performanceNotes','lyricAnchors','guitarChords','finalSheet','chartReviewLyrics'] as const;
  for(const key of fields) if(!equal(current[key],base[key])) Object.assign(next,{[key]:current[key]});
  if(current.keyAnalysis?.confirmed && !equal(current.keyAnalysis,base.keyAnalysis)){
    next.keyAnalysis={...current.keyAnalysis, candidates:incoming.keyAnalysis?.candidates??current.keyAnalysis.candidates};
    next.key=current.key;next.originalKey=current.originalKey;
  }
  if (!equal(current.lyrics, base.lyrics)) {
    const previous = new Map(base.lyrics.map(l => [l.id,l]));
    const aligned = new Map(incoming.lyrics.map(l => [l.id,l]));
    next.lyrics = current.lyrics.map(l => equal(previous.get(l.id),l) ? aligned.get(l.id) ?? l : l);
  }
  const manualGrid=(['bpm','meter','offset','beatTimes'] as const).some(key=>!equal(current[key],base[key]));
  if(manualGrid) for(const key of ['bpm','meter','offset','beatTimes'] as const) Object.assign(next,{[key]:current[key]});
  // A user can pick a word, move or delete a chord between the first
  // full-mix estimate and refinement with the separated accompaniment.
  // A refinement can replace event IDs at the same audio position.
  const pinned=new Set((current.lyricAnchors??[]).filter(a=>a.track==='chords'&&!a.disabled).map(a=>a.eventId));
  for(const m of current.finalSheet?.marks??[])if(m.eventId && (m.edited || m.manualCue!=null))pinned.add(m.eventId);
  if (current.finalSheet?.source==='pdf' && current.finalSheet.gridVersion) {
    next.chords=current.chords.map(c=>positionChord(next,c,chordTime(current,c)));
  } else if (manualGrid || pinned.size || !equal(current.chords,base.chords)) {
    const before = new Map(base.chords.map(c=>[c.id,c]));
    const localIds = new Set(current.chords.map(c=>c.id));
    const changed = current.chords.filter(c=>pinned.has(c.id)||!equal(before.get(c.id),c));
    const deleted = base.chords.filter(c=>!localIds.has(c.id));
    const skip = new Set([...changed,...deleted].map(c=>c.id));
    const protectedTimes=changed.map(c=>chordTime(current,c));
    const removed=deleted.map(c=>({start:chordTime(base,c),end:c.end}));
    const events = [
      ...incoming.chords.filter(c=>{
        if(skip.has(c.id))return false;
        const time=chordTime(incoming,c);
        return !protectedTimes.some(at=>Math.abs(time-at)<.001)
          && !removed.some(r=>time>=r.start-1e-6 && time<(r.end??r.start+.001));
      }).map(chord=>({chord,source:incoming})),
      ...changed.map(chord=>({chord,source:current})),
    ];
    next.chords=events.map(({chord,source})=>positionChord(next,chord,chordTime(source,chord)))
      .sort((a,b)=>chordTime(next,a)-chordTime(next,b));
  }
  if(!equal(current.bassEvents,base.bassEvents)) {
    const before=new Map((base.bassEvents??[]).map(e=>[e.id,e]));
    const local=current.bassEvents??[],ids=new Set(local.map(e=>e.id));
    const changed=local.filter(e=>!equal(e,before.get(e.id)));
    const removed=(base.bassEvents??[]).filter(e=>!ids.has(e.id));
    const protectedRanges=[...changed,...removed],changedIds=new Set(changed.map(e=>e.id));
    const candidates=(incoming.bassEvents??[]).flatMap(event=>{
      if(changedIds.has(event.id)||removed.some(e=>e.id===event.id))return [];
      let parts:BassEvent[]=[event];
      for(const block of protectedRanges)parts=parts.flatMap(part=>{
        if(part.end<=block.start||part.start>=block.end)return [part];
        const split:BassEvent[]=[];
        if(part.start<block.start)split.push({...part,end:block.start});
        if(part.end>block.end)split.push({...part,id:`${event.id}-local-${block.end.toFixed(6)}`.slice(0,120),start:block.end});
        return split;
      });
      return parts;
    });
    next.bassEvents=[...candidates,...changed].sort((a,b)=>a.start-b.start);
  }
  return next;
}
