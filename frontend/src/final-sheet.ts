import { chordTime, positionChord, displayChords, isBassRootCandidate, positionToTime, timeToPosition, type Chord, type Lyric, type Project } from './music';

export type SheetSource = 'pdf' | 'analysis';
export interface FinalMark {
  key: string; symbol: string; kind: 'lyric' | 'instrumental' | 'pending';
  lyricId: string | null; offset: number | null; token: string;
  eventId?: string | null; estimated?: boolean;
  manualCue?:number|null; vocalOnset?:number|null; time: number | null; section: string; edited: boolean; until?: number | null; afterLyric?: string | null;
}
export interface FinalSheet {
  source: SheetSource; marks: FinalMark[]; removed: string[];
  gridVersion?: 1 | null; analysisChords?: Chord[] | null;
}
export function slot(m: FinalMark) {
  if (m.kind === 'lyric') return 'word:' + m.lyricId + ':' + m.offset;
  if (m.time != null) return 'time:' + m.time.toFixed(3);
  return m.key;
}
export function documentLyrics(p: Project) {
  return [...p.lyrics].sort((a,b)=>(a.order ?? Infinity)-(b.order ?? Infinity) || a.start-b.start);
}
function unique(marks: FinalMark[]) {
  const slots = new Map<string, FinalMark>();
  for (const m of marks) if (!slots.get(slot(m))?.edited || m.edited) slots.set(slot(m), m);
  return [...slots.values()];
}
function wordTime(line:Lyric,offset:number) {
  return line.start+(line.end-line.start)*offset/Math.max(Array.from(line.text).length,1);
}
const onsetCache=new WeakMap<Project,Map<string,number>>();
const sungPhrases=new WeakMap<Project,Map<string,{start:number;end:number}>>();
function vocalTimes(p:Project) {
  const cached=onsetCache.get(p);
  if(cached)return cached;
  const map=new Map<string,number>();
  const spans=new Map<string,{start:number;end:number}>();
  const words=(p.lyricAlignment?.detectedSegments??[]).flatMap(s=>s.words).sort((a,b)=>a.start-b.start);
  const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  for(const l of p.lyrics){
    if(l.timePending)continue;
    const offsets:number[]=[];
    const target=Array.from(l.text).map((c,i)=>{
      const token=normalize(c); for(let k=0;k<token.length;k++)offsets.push(i);return token;
    }).join('');
    const heard=words.filter(w=>w.start>=l.start && w.start<l.end && w.end<=l.end+.04)
      .map(w=>({w,text:normalize(w.text)})).filter(entry=>entry.text);
    const transcript=heard.map(entry=>entry.text).join('');
    if(target && transcript===target && heard.every(entry=>entry.w.confidence>=.65 && entry.w.end>entry.w.start))
      spans.set(l.id,{start:heard[0].w.start,end:heard[heard.length-1].w.end});
    let i=0,lastEnd=0;
    for(const {w,text} of heard){
      let pos=i;
      if(transcript!==target){
        // Use neighboring words when the recognizer missed another part of the line.
        pos=-1;
        const hits=new Set<number>();
        for(let before=0;before<=2 && before<=i;before++){
          for(let after=0;after<=2;after++){
            const phrase=transcript.slice(i-before,i+text.length+after);
            if(phrase.length<3 && !(text.length>=2 && phrase===text))continue;
            const hit=target.indexOf(phrase);
            if(hit>=0 && hit===target.lastIndexOf(phrase))hits.add(hit+before);
          }
        }
        if(hits.size===1)pos=[...hits][0];
      }
      if(pos>=lastEnd && w.confidence>=.65 && w.end>w.start && offsets[pos]!=null){
        map.set(l.id+':'+offsets[pos],w.start);
        lastEnd=pos+text.length;
      }
      i+=text.length;
    }
  }
  sungPhrases.set(p,spans);
  onsetCache.set(p,map);return map;
}
function timedMark(p:Project,m:FinalMark,line?:Lyric):FinalMark {
  if(m.kind!=='lyric')return m;
  const vocalOnset=vocalTimes(p).get(m.lyricId+':'+m.offset)??null;
  const fallback=line && m.key.startsWith('pdf:') && m.offset!=null
    ? line.timePending ? null : wordTime(line,m.offset) : m.time;
  return {...m,vocalOnset,time:m.manualCue??vocalOnset??fallback};
}
export function atWord(m: FinalMark, line: Lyric, offset: number): FinalMark {
  const chars = Array.from(line.text);
  return {...m, estimated:false, vocalOnset:null, kind:'lyric', lyricId:line.id, offset, token:chars[offset],
    time:m.time ?? (line.timePending ? null : wordTime(line,offset))};
}
export function sheetCandidates(p: Project, source: SheetSource): FinalMark[] {
  const lyrics = documentLyrics(p);
  const byId = new Map(lyrics.map(l=>[l.id,l]));
  if (source === 'pdf') {
    const sourceMarks = [...(p.guitarChords ?? [])].sort((a,b)=>(a.printOrder ?? Infinity)-(b.printOrder ?? Infinity));
    const counts = new Map<string,number>();
    return unique(sourceMarks.map((c):FinalMark=>{
      const line = c.lyricId ? byId.get(c.lyricId) : null;
      const offset = c.charOffset;
      const token = line && offset != null ? Array.from(line.text)[offset] : '';
      const pos = token ? line!.id+':'+offset : [c.section,c.bar,c.beat,c.afterLyric].join(':');
      const nth = counts.get(pos) ?? 0;
      counts.set(pos,nth+1);
      return {key:'pdf:'+pos+':'+nth, symbol:c.symbol, kind:token?'lyric':c.lyricId?'pending':'instrumental',
        lyricId:line?.id ?? null, offset, token:token || '', time:line?.timePending ? null : c.start ?? (line && offset!=null ? wordTime(line,offset) : null),
        section:c.section ?? '', afterLyric:c.afterLyric, edited:false};
    }).map(m=>timedMark(p,m,byId.get(m.lyricId??''))));
  }
  return gridMarks(p, p.finalSheet?.analysisChords ?? p.chords);
}

/** The chord grid supplies the audio clock. An anchor only selects printed text. */
function gridMarks(p: Project, chords: Chord[], saved: FinalMark[] = []): FinalMark[] {
  const lines = documentLyrics(p);
  const byId = new Map(lines.map(l => [l.id, l]));
  const previous = new Map(saved.map(m => [m.eventId, m]));
  const anchors = new Map((p.lyricAnchors ?? []).filter(a => !a.disabled && a.track === 'chords').map(a => [a.eventId, a]));
  const vocals = vocalTimes(p);
  const wordsByLine = new Map<string, {offset:number;start:number}[]>();
  for (const line of lines) {
    const words = Array.from(line.text).flatMap((_, offset) => {
      const start = vocals.get(line.id + ':' + offset);
      return start == null ? [] : [{offset, start}];
    });
    wordsByLine.set(line.id, words);
  }
  const ordered = displayChords(chords);
  return ordered.map((c, i) => {
    const old = previous.get(c.id);
    const time = Math.max(0, chordTime(p,c));
    const next = ordered[i+1];
    const section = p.sections.find(s => s.startBar <= c.bar && s.endBar >= c.bar)?.name ?? '';
    const mark: FinalMark = {key:old?.key ?? 'grid:'+c.id, eventId:c.id, symbol:c.label,
      time, until:next ? chordTime(p,next) : p.duration, section:old?.section || section,
      kind:'instrumental', offset:null, token:'', lyricId:null, edited:old?.edited ?? false, afterLyric:old?.afterLyric};
    const anchor = anchors.get(c.id);
    const anchored = anchor && byId.get(anchor.lyricId);
    let line:Lyric|undefined, offset:number|undefined;
    if (anchored && anchored.text.slice(anchor!.startOffset,anchor!.endOffset) === anchor!.text) {
      line = anchored;
      offset = Array.from(line.text.slice(0,anchor!.startOffset)).length;
      if (old?.estimated && anchor!.id==='anchor-'+c.id) mark.estimated=true;
    } else if (old?.kind === 'lyric' && old.offset != null && old.lyricId) {
      mark.estimated=old.estimated;
      line = byId.get(old.lyricId);
      if (!line || Array.from(line.text)[old.offset] !== old.token) return {...mark,kind:'pending'};
      offset = old.offset;
    } else if (old?.kind === 'instrumental' && old.key.startsWith('pdf:')) {
      return mark;
    } else if (old?.kind === 'pending') {
      return {...mark,kind:'pending'};
    } else {
      line = lines.filter(l => !l.timePending && l.text.trim() && l.start <= time + 1e-7 && time < l.end).at(-1);
      if (!line) return mark;
      const sung=sungPhrases.get(p)?.get(line.id);
      if (sung && (time < sung.start-.18 || time > sung.end+.18)) {
        return {...mark,afterLyric:time>sung.end ? line.id : undefined};
      }
      const chars = Array.from(line.text);
      const words = wordsByLine.get(line.id) ?? [];
      const nearby = words.filter(w => Math.abs(w.start-time) <= .18).sort((a,b) => Math.abs(a.start-time)-Math.abs(b.start-time))[0];
      const within = words.filter(w => w.start<=time).at(-1);
      // Word starts inside one recognized ASR token cannot be inferred.
      const heard = within && p.lyricAlignment?.detectedSegments.some(s => s.words.some(w =>
        Math.abs(w.start-within.start)<.001 && w.start<=time && time<w.end));
      offset = nearby?.offset ?? (heard ? within?.offset : undefined);
      if (offset == null) {
        offset = Math.max(0, Math.min(chars.length-1, Math.floor((time-line.start)/Math.max(.001,line.end-line.start)*chars.length)));
        while (offset>0 && /\s/u.test(chars[offset])) offset--;
        while (offset>0 && /[A-Za-z’']/u.test(chars[offset]) && /[A-Za-z’']/u.test(chars[offset-1])) offset--;
        mark.estimated = true;
      }
    }
    const token = Array.from(line.text)[offset!];
    return {...mark,kind:'lyric',lyricId:line.id,offset:offset!,token,
      vocalOnset:vocals.get(line.id+':'+offset) ?? null,manualCue:old?.manualCue!=null ? time : null};
  });
}

function usableMark(p:Project,m:FinalMark) {
  if (m.kind !== 'lyric') return m;
  const line = p.lyrics.find(l=>l.id===m.lyricId);
  if (!line || Array.from(line.text)[m.offset ?? -1]!==m.token) return {...m,kind:'pending' as const,time:m.manualCue ?? null};
  return timedMark(p,m,line);
}

/** Upgrade the previous independent print snapshot, retaining the original candidates for comparison. */
export function materializeSheet(p: Project): Project {
  const sheet = p.finalSheet;
  if (!sheet) return p;
  if (!sheet.gridVersion) {
    const marks = sheet.marks.map((m,index)=>{
      const ready=usableMark(p,m);
      // An older score may store a confirmed cue in time without a manualCue.
      // Only fill a missing timestamp from the current vocal alignment.
      const time=m.manualCue ?? m.time ?? ready.time;
      const legacy=p.chords.find(c=>m.key==='analysis:'+c.bar+':'+c.beat);
      let id=legacy?.id ?? 'legacy-sheet-'+index;
      while(!legacy && p.chords.some(c=>c.id===id)) id+='-';
      return {...ready,time,eventId:time!=null?id:null};
    });
    return writeSheet(p, sheet.source, marks, sheet.removed);
  }
  const waiting = sheet.marks.filter(m=>!m.eventId);
  const ready = waiting.map(m=>usableMark(p,m)).filter(m=>m.time!=null && m.kind!=='pending');
  if (!ready.length) return p;
  const keys = new Set(ready.map(m=>m.key));
  const added = writeSheet(p, sheet.source, ready, sheet.removed);
  return {...p,
    chords:[...p.chords,...added.chords.filter(c=>!isBassRootCandidate(c))],
    lyricAnchors:[...(p.lyricAnchors??[]),...(added.lyricAnchors??[]).filter(a=>a.track==='chords')],
    finalSheet:{...sheet, marks:[...sheet.marks.filter(m=>!keys.has(m.key)), ...added.finalSheet!.marks]}};
}

const resolvedCache = new WeakMap<Project, FinalSheet>();
export function resolvedSheet(input: Project): FinalSheet {
  const existing=resolvedCache.get(input);
  if(existing)return existing;
  const p = materializeSheet(input), saved = p.finalSheet;
  const sheet:FinalSheet = {source:saved?.source ?? 'analysis', removed:saved?.removed ?? [], gridVersion:1,
    marks:[...gridMarks(p,p.chords,saved?.marks),...(saved?.marks??[]).filter(m=>!m.eventId).map(m=>usableMark(p,m))]};
  resolvedCache.set(input,sheet);
  return sheet;
}

export function gridLyricParts(p:Project,line:Lyric) {
  const marks=resolvedSheet(p).marks.filter(m=>m.kind==='lyric' && m.lyricId===line.id && m.eventId && m.time!=null);
  const fragments:{text:string;mark?:{eventId:string;time:number;estimated:boolean;symbol:string}}[]=[];
  const chars=Array.from(line.text);
  for(let offset=0;offset<chars.length;offset++){
    const hits=marks.filter(m=>m.offset===offset);
    const first=hits[0];
    if(first) fragments.push({text:chars[offset],mark:{eventId:first.eventId!,time:first.time!,estimated:hits.some(m=>m.estimated),symbol:hits.map(m=>m.symbol).join(' / ')}});
    else if(fragments.length && !fragments[fragments.length-1].mark) fragments[fragments.length-1].text+=chars[offset];
    else fragments.push({text:chars[offset]});
  }
  return fragments;
}

function wordAnchor(m:FinalMark, line:Lyric|undefined, id:string) {
  if(!line || m.kind!=='lyric' || m.offset==null)return;
  const chars=Array.from(line.text), token=chars[m.offset];
  if(!token || token!==m.token)return;
  const start=chars.slice(0,m.offset).join('').length;
  return {id:id.length<=113?'anchor-'+id:crypto.randomUUID(),track:'chords' as const,eventId:id,
    lyricId:line.id,startOffset:start,endOffset:start+token.length,text:token,disabled:false};
}

function writeSheet(p:Project, source:SheetSource, marks:FinalMark[], removed:string[]):Project {
  const originals = p.finalSheet?.analysisChords ?? p.chords;
  const known = new Map([...originals,...p.chords].map(c=>[c.id,c]));
  const chords:Chord[] = p.chords.filter(isBassRootCandidate);
  const anchors = (p.lyricAnchors??[]).filter(a=>a.track!=='chords');
  const records:FinalMark[] = [];
  for(const m of marks) {
    if(m.time==null) {records.push({...m,eventId:null});continue;}
    const legacy = !m.eventId && m.key.startsWith('analysis:') ? originals.find(c=>m.key==='analysis:'+c.bar+':'+c.beat) : undefined;
    const id = m.eventId ?? legacy?.id ?? crypto.randomUUID();
    const old = known.get(id);
    const changed = !old || old.label!==m.symbol || Math.abs(chordTime(p,old)-m.time)>.00001;
    const chord:Chord = changed ? positionChord(p,{id,label:m.symbol,bar:1,beat:1,
      end:Math.max(m.time,m.until??old?.end??m.time),source:'manual',confidence:old?.confidence??1,locked:true},m.time) : old!;
    chords.push(chord);
    // Keep inferred positions live; explicit anchors move through lyric splits and merges.
    const anchor = m.edited || m.key.startsWith('pdf:') || (!p.finalSheet?.gridVersion && !m.estimated)
      ? wordAnchor(m,p.lyrics.find(l=>l.id===m.lyricId),id) : undefined;
    if(anchor) anchors.push(anchor);
    else anchors.push(...(p.lyricAnchors??[]).filter(a=>a.track==='chords'&&a.eventId===id));
    if(m.edited || m.kind==='pending' || m.key.startsWith('pdf:') || m.manualCue!=null) records.push({...m,eventId:id});
  }
  return {...p,chords,lyricAnchors:anchors,finalSheet:{gridVersion:1,analysisChords:originals,source,removed,marks:records}};
}

/** Keep manual grid edits when the performer refreshes the draft from either source. */
export function preserveChordWordsOnMove(before:Project, after:Project):Project {
  if(before.chords===after.chords || before.bpm!==after.bpm || before.meter!==after.meter ||
      before.offset!==after.offset || before.beatTimes!==after.beatTimes || before.lyrics!==after.lyrics ||
      before.key!==after.key || before.finalSheet!==after.finalSheet) return after;
  const byId=new Map(after.chords.map(c=>[c.id,c]));
  const sheet=resolvedSheet(before), stored=after.finalSheet?.marks??[];
  const saved=new Map(stored.filter(m=>m.eventId).map(m=>[m.eventId,m]));
  const removed=new Set(sheet.removed);
  const anchors=[...(after.lyricAnchors??[])];
  let changed=false;
  for(const mark of sheet.marks){
    if(!mark.eventId)continue;
    const chord=byId.get(mark.eventId);
    if(!chord){
      removed.add(mark.key);removed.add(slot(mark));saved.delete(mark.eventId);
      changed=true;
      continue;
    }
    const time=chordTime(after,chord);
    const moved=mark.time!=null && Math.abs(mark.time-time)>.00001;
    if(!moved && chord.label===mark.symbol)continue;
    changed=true;
    const updated={...mark,symbol:chord.label,time,manualCue:moved?time:mark.manualCue,edited:true};
    saved.set(chord.id,updated);
    // Use the same UTF-16 anchor as the lyric editor, so later splits and joins
    // preserve the printed word even if the audio cue is in another phrase.
    if(!anchors.some(a=>a.track==='chords' && a.eventId===chord.id)){
      const anchor=wordAnchor(mark,before.lyrics.find(l=>l.id===mark.lyricId),chord.id);
      if(anchor)anchors.push(anchor);
    }
  }
  if(!changed)return after;
  return {...after,lyricAnchors:anchors,finalSheet:{source:sheet.source,gridVersion:1,removed:[...removed],
    analysisChords:before.finalSheet?.analysisChords??before.chords,marks:[...stored.filter(m=>!m.eventId),...saved.values()]}};
}

export function adoptSource(input: Project, source: SheetSource, replaceAll=false): Project {
  const current=materializeSheet(input), existing=resolvedSheet(current);
  const p=replaceAll ? {...current,lyricAnchors:current.lyricAnchors?.filter(a=>a.track!=='chords')} : current;
  const keep=replaceAll ? [] : existing.marks.filter(m=>m.edited);
  const removed=replaceAll?[]:existing.removed;
  const excluded=new Set([...removed,...keep.flatMap(m=>[m.key,slot(m)])]);
  const keptIds=new Set(keep.map(m=>m.eventId).filter(Boolean));
  const next=sheetCandidates(p,source).filter(m=>!keptIds.has(m.eventId)&&!excluded.has(slot(m))&&!excluded.has(m.key));
  return writeSheet(p,source,[...next,...keep],removed);
}
export function changeFinalMark(input: Project, original: FinalMark, replacement: FinalMark | null): Project {
  const p=materializeSheet(input), sheet=resolvedSheet(p);
  const target=sheet.marks.find(m=>m.key===original.key || (m.eventId && m.eventId===original.eventId)) ??
    corresponding(original,sheet.marks,true);
  const removed=new Set(sheet.removed);
  if (target) {removed.add(target.key);removed.add(slot(target));}
  const edits:FinalMark[] = [];
  if (replacement) {
    const at=replacement.manualCue ?? replacement.time ?? target?.time ?? usableMark(p,replacement).time;
    edits.push({...replacement,eventId:target?.eventId ?? replacement.eventId,key:target?.key??original.key,time:at,edited:true,estimated:false});
  }
  const updated=writeSheet(p,sheet.source,edits,[...removed]);
  const untouched=p.chords.filter(c=>c.id!==target?.eventId && !isBassRootCandidate(c));
  return {...updated,chords:[...untouched,...updated.chords],
    lyricAnchors:[...(p.lyricAnchors??[]).filter(a=>a.track==='chords'&&a.eventId!==target?.eventId),...(updated.lyricAnchors??[])],
    finalSheet:{...updated.finalSheet!,marks:[
      ...(p.finalSheet?.marks??[]).filter(m=>m.key!==target?.key && !(target?.eventId && m.eventId===target.eventId)),
      ...updated.finalSheet!.marks]}};
}
export function corresponding(mark:FinalMark, candidates:FinalMark[], approximate=false) {
  const exact=candidates.find(c=>slot(c)===slot(mark));
  if(exact || !approximate || mark.time==null) return exact;
  const at=mark.time;
  return candidates.filter(c=>c.time!=null && c.time<=at+.001 && (c.until==null ? Math.abs(at-c.time)<.08 : at<c.until)).sort((a,b)=>b.time!-a.time!)[0];
}
export interface SheetRow {line?:Lyric; section:string; chords:FinalMark[]; fills:NonNullable<Project['manualFills']>}
export function sheetRows(p:Project, sheet=resolvedSheet(p)):SheetRow[] {
  vocalTimes(p);
  const sung=sungPhrases.get(p)!;
  const lyrics=documentLyrics(p).filter(l=>l.text.trim());
  const marks=new Map<string,FinalMark[]>();
  for(const m of sheet.marks) if(m.kind==='lyric' && m.lyricId) {
    const list=marks.get(m.lyricId)??[];list.push(m);marks.set(m.lyricId,list);
  }
  let previous='';
  const rows:SheetRow[]=lyrics.map(line=>{
    const chords=marks.get(line.id)??[];
    previous=line.chartSection || chords.find(c=>c.section)?.section || (chords.some(c=>c.key.startsWith('pdf:'))?'主歌':previous) || '歌词';
    return {line,section:previous,chords,fills:[]};
  });
  const instrumental=new Map<number,Map<string,SheetRow>>();
  function boundary(time:number) {
    const index=lyrics.findIndex(l=>!l.timePending && (sung.get(l.id)?.start??l.start)>time);
    return index<0?lyrics.length:index;
  }
  function instrumentalRow(index:number,section:string) {
    const groups=instrumental.get(index)??new Map<string,SheetRow>();instrumental.set(index,groups);
    let row=groups.get(section);
    if(!row) {row={section,chords:[],fills:[]};groups.set(section,row);}
    return row;
  }
  for(const m of sheet.marks.filter(m=>m.kind==='instrumental' || (m.kind==='pending' && m.time!=null))) {
    const prior=m.afterLyric?lyrics.findIndex(l=>l.id===m.afterLyric):-1;
    const index=prior>=0?prior+1:
      /前奏|intro/i.test(m.section)?0:/结尾|尾奏|outro/i.test(m.section)?lyrics.length:m.time!=null?boundary(m.time):0;
    const nearbyUntimed = [lyrics[index-1],lyrics[index]].some(l=>l?.timePending);
    const label = /前奏|间奏|尾奏|结尾|intro|outro|interlude/i.test(m.section) ? m.section
      : nearbyUntimed || !lyrics.length ? '小节和弦' : index===0?'前奏':index===lyrics.length?'尾奏':'间奏';
    instrumentalRow(index,label).chords.push(m);
  }
  for(const g of p.manualFills??[]) {
    if(!g.notes.length) continue;
    const t=g.notes[0].start;
    const index=boundary(t);
    const passage=[...(instrumental.get(index)?.values()??[])].find(r=>r.chords.some(m=>m.time!=null&&m.time<=t));
    const row=rows.find(r=>{
      if(!r.line || r.line.timePending)return false;
      const span=sung.get(r.line.id)??r.line;
      return span.start<=t && t<span.end;
    }) ?? passage ?? instrumentalRow(index,'加花');
    row.fills.push(g);
  }
  const all:SheetRow[]=[];
  for(let i=0;i<=rows.length;i++){all.push(...(instrumental.get(i)?.values()??[]));if(i<rows.length)all.push(rows[i]);}
  return all;
}

