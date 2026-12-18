import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, LoaderCircle, Upload } from 'lucide-react';
import type { Project } from './music';
import { featureRunning } from './project-features';
import {
  deleteGuitarChord,
  guitarChordStatusLabel,
  importGuitarChordPdf,
  lyricCharacterAt,
  patchGuitarChord,
  projectFromGuitarChordImport,
  readGuitarChords,
  stepGuitarChordOffset,
  GuitarChordRequestError,
} from './guitar-chords';

type Phase = 'idle' | 'loading' | 'done';

export function GuitarChordImportForm({ project, persist, onProject, onClose, onView, onCompare }: { project: Project; persist: () => Promise<Project | null>; onProject: (next: Project, summary: string) => void; onClose: () => void; onLyrics: () => void; onView: () => void; onCompare: () => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pdfLyrics,setPdfLyrics]=useState(!project.lyrics.length);
  const [preview,setPreview]=useState<string[]|null>(null);
  async function readPreview(selected:File) {
    setPhase('loading');setError('');setPreview(null);
    const data=new FormData();data.append('file',selected);
    try {
      const res=await fetch('/api/projects/'+project.id+'/chords/preview-pdf',{method:'POST',body:data});
      const value=await res.json();
      if(!res.ok)throw Error(value.detail || '参考谱读取失败。');
      if(alive.current)setPreview(value.lines);
    } catch(e){if(alive.current)setError(e instanceof Error?e.message:'参考谱读取失败。');}
    finally{if(alive.current)setPhase('idle');}
  }
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function submit(selected = file) {
    if (!selected || busy.current) return;
    setError('');
    setSummary('');
    setWarnings([]);
    setPhase('loading');
    busy.current = true;
    try {
      const current = await persist();
      if (!alive.current) return;
      if (!current) {
        setPhase('idle');
        setError('请先保存当前修改后再导入和弦谱。');
        return;
      }
      const result = await importGuitarChordPdf(current.id, selected, fetch, {pdfLyrics, revision:current.revision});
      if (!alive.current) return;
      let next = projectFromGuitarChordImport(result);
      const warnings=[...result.warnings];
      if(next.audioSource!=='uploaded_bass' && !featureRunning(next) && next.lyrics.some(l=>!l.timePending) && !next.lyricAlignment?.detectedSegments.some(s=>s.words.length)){
        try{
          const response=await fetch('/api/projects/'+next.id+'/lyrics/align',{method:'POST',
            headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'recognize',model:'base',revision:next.revision})});
          const report=await response.json();
          if(!response.ok)throw Error(String(report.detail??'人声任务未启动'));
          next=report;
        }catch(e){warnings.push('参考谱已保存。人声对字未启动：'+(e instanceof Error?e.message:String(e)));}
      }
      if(!alive.current)return;
      const anchored = result.added.filter(chord => chord.lyricId && chord.charOffset !== null);
      const lines = new Set(anchored.map(chord => chord.lyricId)).size;
      const instrumental = result.added.length - anchored.length;
      const text = result.added.length
        ? [anchored.length && `${anchored.length} 个候选和弦已对到 ${lines} 段歌词。`,
           instrumental && `${instrumental} 个候选和弦位于无歌词处。`].filter(Boolean).join(' ')
        : '没有新增候选和弦，已校对的和弦已保留。';
      setPhase('done');
      setSummary(text);
      setWarnings(warnings);
      onProject(next, text);
    } catch (reason) {
      if (!alive.current) return;
      setPhase('idle');
      setError(reason instanceof GuitarChordRequestError ? reason.detail : reason instanceof Error && reason.message ? reason.message : '和弦谱请求失败，没有改动现有内容。');
    } finally {
      busy.current = false;
    }
  }


  return <form onSubmit={event => { event.preventDefault(); if (phase === 'done') onView(); else void submit(); }}>
    <p className="modal-description">选择《{project.title}》的参考和弦谱，将谱上的和弦对到当前歌词的对应字上。每个候选和弦都可以点开校对。</p>
    <label className="file-label"><Upload size={14}/>选择和弦谱 PDF<input type="file" disabled={phase==='loading'} accept="application/pdf,.pdf" onChange={event => { const next = event.target.files?.[0] ?? null; setFile(next); setPreview(null); setError(''); setPhase('idle'); setSummary(''); setWarnings([]); if(next)void readPreview(next); }} /></label>
    {preview && phase!=='done'&&<fieldset><legend>采用哪份歌词</legend>
      <label><input type="radio" checked={!pdfLyrics} disabled={!project.lyrics.length} onChange={()=>setPdfLyrics(false)}/>保留工程歌词（{project.lyrics.length} 段）</label>
      <label><input type="radio" checked={pdfLyrics} onChange={()=>setPdfLyrics(true)}/>采用 PDF 歌词（{preview.length} 行）</label>
      <details open><summary>对照歌词</summary><div style={{display:'flex',gap:16,maxHeight:220,overflow:'auto'}}>{[project.lyrics.map(l=>l.text),preview].map((list,i)=><div style={{flex:1,whiteSpace:'pre-wrap'}} key={i}><strong>{i?'参考 PDF':'工程歌词'}</strong><p>{list.join('\n')}</p></div>)}</div></details></fieldset>}
    {file && <p className="quiet-hint">{file.name}</p>}
    {phase === 'loading' && <p className="guitar-chord-status" role="status"><LoaderCircle size={15} className="spin" />正在读取和弦谱…已确认的内容不会被改写。</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {summary && <p className="guitar-chord-status" role="status">{summary}</p>}
    {warnings.map(warning => <p className="quiet-hint" key={warning}>{warning}</p>)}
    <div className="form-actions">
      <button className="secondary" type="button" onClick={onClose}>关闭</button>
      {phase==='done'&&<button className="secondary" type="button" onClick={onCompare}>比较并采用参考和弦</button>}
      <button className="primary" type="submit" disabled={!file || !preview || phase === 'loading'}>{phase === 'loading' ? '正在读取…' : phase === 'done' ? '回到小节网格' : '对齐和弦与歌词'}</button>
    </div>
  </form>;
}

export function GuitarChordForm({ project, chordId, persist, onProject, onDelete, onClose }: { project: Project; chordId: string; persist: () => Promise<Project | null>; onProject: (next: Project) => void; onDelete: (next: Project) => void; onClose: () => void }) {
  const existing = readGuitarChords(project).find(chord => chord.id === chordId);
  const [symbol, setSymbol] = useState(existing?.symbol ?? '');
  const [lyricId, setLyricId] = useState(existing?.lyricId ?? project.lyrics[0]?.id ?? '');
  const [charOffset, setCharOffset] = useState(existing?.charOffset ?? 0);
  const [section, setSection] = useState(existing?.section ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lyric = project.lyrics.find(item => item.id === lyricId);
  const at = lyric ? lyricCharacterAt(lyric.text, charOffset) : null;
  if (!existing) return <p className="modal-description">这个吉他和弦已经不在工程里。</p>;
  const chord = existing;
  const candidate = chord.status === 'candidate';

  function fail(reason: unknown) {
    setError(reason instanceof GuitarChordRequestError ? reason.detail : reason instanceof Error && reason.message ? reason.message : '没有改动这个和弦。');
  }
  async function confirm() {
    if (busy) return;
    const nextSection = section.trim() ? section.trim() : null;
    const changed = symbol !== chord.symbol || nextSection !== chord.section || (lyricId || null) !== chord.lyricId || (lyricId ? charOffset : null) !== chord.charOffset;
    if (changed) {
      setError('请先保存修改。确认校对只接受已经保存的和弦，不会带上未保存的改动。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const current = await persist();
      if (!current) { setError('请先保存当前修改后再确认这个和弦。'); return; }
      const result = await patchGuitarChord(current.id, chord.id, { status: 'confirmed', revision: current.revision });
      onProject(result.project);
      onClose();
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  }
  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const current = await persist();
      if (!current) { setError('请先保存当前修改后再保存这个和弦。'); return; }
      const result = await patchGuitarChord(current.id, chord.id, {
        symbol,
        section: section.trim() ? section.trim() : null,
        lyricId: lyricId || null,
        charOffset: lyricId ? charOffset : null,
        revision: current.revision,
      });
      onProject(result.project);
      onClose();
    } catch (reason) {
      fail(reason);
    } finally {
      setBusy(false);
    }
  }
  function move(direction: -1 | 1) {
    if (!lyric) return;
    const next = stepGuitarChordOffset(lyric.text, at ? charOffset : 0, direction);
    if (next === null) return;
    setCharOffset(next);
    setError('');
  }

  return <form onSubmit={event => void save(event)}>
    <p className="modal-description">这是歌词上方的吉他和弦，和贝斯音名分开保存。确认或手改之后，再次导入不会覆盖它。当前状态：{guitarChordStatusLabel(chord.status)}{candidate ? '，还不是已核对的结果。' : '。'}</p>
    <label>和弦符号<input autoFocus required value={symbol} maxLength={40} placeholder="G / Bm / E7" onChange={event => setSymbol(event.target.value)} /></label>
    <label>对齐到歌词<select aria-label="对齐到哪一句歌词" value={lyricId} onChange={event => { setLyricId(event.target.value); setCharOffset(0); }}>
      {project.lyrics.map((item, index) => <option key={item.id} value={item.id}>{index + 1}. {item.text}</option>)}
    </select></label>
    <div className="guitar-chord-token" role="group" aria-label="点击和弦对应的字">{lyric?.text ? Array.from(lyric.text, (char, i) =>
      <button key={i} type="button" aria-pressed={i === charOffset} title={`第 ${i + 1} 个字`} onClick={() => {setCharOffset(i);setError('');}}>{char}</button>
    ) : '这一句里还没有可对齐的字。'}</div>
    <div className="form-actions">
      <button type="button" className="secondary" onClick={() => move(-1)} disabled={!lyric || charOffset <= 0}>上一个字</button>
      <button type="button" className="secondary" onClick={() => move(1)} disabled={!lyric || charOffset >= Array.from(lyric.text).length - 1}>下一个字</button>
    </div>
    <label>段落标签（可空）<input value={section} maxLength={40} placeholder="主歌 / 副歌" onChange={event => setSection(event.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions">
      <button className="danger" type="button" onClick={() => onDelete(deleteGuitarChord(project, chord.id))}>删除此和弦</button>
      {candidate && <button className="secondary" type="button" disabled={busy} onClick={() => void confirm()}><Check size={15} />确认校对</button>}
      <button className="primary" type="submit" disabled={busy}><Check size={15} />保存修改</button>
    </div>
  </form>;
}
