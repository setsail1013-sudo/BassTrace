import { useMemo, useRef, useState } from 'react';
import type { Project } from './music';
import { formatTime, timeToPosition, positionToTime } from './music';
import { adoptSource, atWord, changeFinalMark, corresponding, documentLyrics, resolvedSheet, sheetCandidates, sheetRows, slot, type FinalMark, type SheetSource } from './final-sheet';
import { FinalSheetBody, sheetCss } from './FinalSheetBody';

type Props={p:Project;playhead:number;playing:boolean;alignVoice:()=>void;edit:(fn:(p:Project)=>Project)=>void;listen:(t:number)=>void;onTime:(id:string)=>void;comparison?:boolean};
export function FinalSheetEditor({p,edit,listen,onTime,playhead,playing,alignVoice,comparison=false}:Props) {
  const [editing,setEditing]=useState(comparison);
  const [reference,setReference]=useState<FinalMark|null>(null);
  const [compare,setCompare]=useState(comparison), [selected,select]=useState<FinalMark|null>(null);
  const [symbol,setSymbol]=useState(''),[lineId,setLine]=useState(''),[offset,setOffset]=useState<number|null>(null);
  const [error,setError]=useState(''), [reset,setReset]=useState(false);
  const [filter,setFilter]=useState<'all'|'lyric'|'pending'|'instrumental'>('all');
  const [page,setPage]=useState(0);
  const [cue,setCue]=useState<number|null>(null);
  const [review,setReview]=useState(false);
  const form=useRef<HTMLDivElement>(null);
  const model=useMemo(()=>{
    const pdf=sheetCandidates(p,'pdf'),analysis=sheetCandidates(p,'analysis'),sheet=resolvedSheet(p);
    const choices=new Map<string,FinalMark>();
    const paired=new Set(pdf.map(m=>corresponding(m,analysis,true)?.key));
    for(const m of [...analysis.filter(m=>!paired.has(m.key)),...pdf,...sheet.marks.filter(m=>m.kind==='pending')]) choices.set(slot(m),m);
    const differences=[...choices.values()].filter(m=>m.kind==='pending'||(pdf.length>0 && (corresponding(m,pdf)?.symbol!==corresponding(m,analysis,true)?.symbol || slot(m)!==slot(corresponding(m,analysis,true)??m))))
      .sort((a,b)=>Number(b.kind==='lyric')-Number(a.kind==='lyric') || (a.time??Infinity)-(b.time??Infinity));
    return {pdf,analysis,sheet,differences,rows:sheetRows(p,sheet),lines:documentLyrics(p)};
  },[p]);
  const {pdf,analysis,sheet,lines}=model;
  const differences=model.differences.filter(m=>filter==='all'||m.kind===filter);
  const lastPage=Math.max(0,Math.ceil(differences.length/10)-1),currentPage=Math.min(page,lastPage);
  const pending=sheet.marks.filter(m=>m.kind==='pending').length;
  function pick(candidate:FinalMark) {
    const event=sheet.marks.find(m=>m.key===candidate.key || (m.eventId && m.eventId===candidate.eventId))
      ?? corresponding(candidate,sheet.marks,true);
    const m=event ?? candidate;
    setReference(candidate.key.startsWith('pdf:') ? candidate : null);
    const line=lines.find(l=>l.id===m.lyricId)??lines.find(l=>m.time!=null && l.start<=m.time&&m.time<l.end);
    setCue(m.manualCue??null);select(m);setSymbol(m.symbol);setLine(line?.id??lines.find(l=>l.text.trim())?.id??'');setOffset(m.kind==='lyric'?m.offset:null);setError('');
    requestAnimationFrame(()=>form.current?.scrollIntoView({block:'center'}));
  }
  function chooseSource(source:SheetSource,replace=false) {
    edit(current=>adoptSource(current,source,replace));select(null);setReset(false);
  }
  function commit(value:string) {
    if(!selected)return;
    value=value.trim().normalize('NFKC').replace(/♯/g,'#').replace(/♭/g,'b');
    if(!/^[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|m)?[0-9]*(?:sus[24]|add[0-9]+|maj[0-9]+|m[0-9]+)?(?:[#b][0-9]+)*(?:\([A-Za-z0-9#b,+-]+\))?)(?:\/[A-G][#b]?)?$/.test(value)||value.length>40){setError('请输入有效的和弦名，例如 Bm7 或 D/F#。');return;}
    const line=lines.find(l=>l.id===lineId);
    let next={...selected,symbol:value};
    if(line && offset!=null) {
      if(line.id!==selected.lyricId||offset!==selected.offset||selected.kind!=='lyric')next=atWord(next,line,offset);
    } else if(selected.kind!=='instrumental'){setError('请点选对应的歌词字。');return;}
    next={...next,manualCue:cue,time:cue??next.time};
    edit(current=>changeFinalMark(current,selected,next));select(null);
  }
  const line=lines.find(l=>l.id===lineId);
  const needsReview=sheet.marks.filter(m=>m.kind==='lyric' && m.estimated);
  const active=playing?sheet.marks.filter(m=>m.kind!=='pending'&&m.time!=null&&m.time<=playhead).reduce<FinalMark|null>((last,m)=>!last||last.time!<m.time!?m:last,null):null;
  function shiftCue(delta:number){
    const at=cue??selected?.time??playhead;
    const pos=timeToPosition(p,at);
    setCue(Math.max(0,Math.min(p.duration,positionToTime(p,pos.bar,pos.beat+delta))));
  }
  const altPdf=reference ?? (selected && (corresponding(selected,pdf) ?? pdf.find(m=>corresponding(m,model.sheet.marks,true)?.key===selected.key)));
  const altAnalysis=selected&&corresponding(selected,analysis,true);
  return <section className="final-editor"><style>{sheetCss}</style>
    <div className="final-actions no-print"><button data-compare aria-expanded={editing} onClick={()=>{setEditing(!editing);setCompare(!editing&&pdf.length>0);select(null);}}>{editing?'结束校对':'校对和弦与字位'}</button></div>
    {editing&&<><div className="final-tools" aria-label="定稿来源">{(['pdf','analysis'] as const).map(source=><button key={source} disabled={!model[source].length} aria-pressed={sheet.source===source} onClick={()=>chooseSource(source)}>整首采用{source==='pdf'?' PDF':'分析'}</button>)}
    <button disabled={!lines.some(l=>l.text.trim())} onClick={()=>pick({key:'manual:'+crypto.randomUUID(),symbol:'',kind:'pending',lyricId:null,offset:null,token:'',time:null,section:'',edited:true})}>添加和弦</button>
    <button aria-expanded={compare} onClick={()=>setCompare(!compare)}>查看差异（{model.differences.length}）</button>
    {p.finalSheet&&<button onClick={()=>setReset(!reset)}>用此来源替换全部</button>}</div>
    {reset&&<div className="final-actions">用当前来源重建整首，包含手改和删除的位置。<button onClick={()=>chooseSource(sheet.source,true)}>确认替换</button><button onClick={()=>setReset(false)}>取消</button></div>}
    <div className="final-actions"><button disabled={p.lyricAlignment?.state==='running'} onClick={alignVoice}>{p.lyricAlignment?.state==='running'?'正在听人声…':'按人声对字'}</button>
      <button aria-expanded={review} onClick={()=>setReview(!review)}>句内字位待核对（{needsReview.length}）</button></div>
    {!!p.chartReviewLyrics?.length&&<details><summary>参考谱歌词待核对（{p.chartReviewLyrics.length}）</summary>{lines.filter(l=>p.chartReviewLyrics?.includes(l.id)).map(l=><div className="final-actions" key={l.id}><span>{l.text}</span><button onClick={()=>listen(l.start)}>试听本句</button><button onClick={()=>pick({key:'manual:'+crypto.randomUUID(),kind:'pending',lyricId:l.id,offset:null,time:l.start,symbol:'',token:'',section:'',edited:true})}>指定和弦与字位</button><button onClick={()=>edit(curr=>({...curr,chartReviewLyrics:curr.chartReviewLyrics?.filter(id=>id!==l.id)}))}>已核对</button></div>)}</details>}
    {p.lyricAlignment?.state==='error'&&<p role="alert">{p.lyricAlignment.error}</p>}
    {review&&<div className="final-diff">{needsReview.map(m=><button key={m.key} onClick={()=>pick(m)}>{formatTime(m.time??0)} · {m.symbol} / {m.token}</button>)}</div>}
    {pending>0&&<button className="text-action" onClick={()=>{setFilter('pending');setPage(0);setCompare(true);}}>{pending} 处待定位 · 指定歌词后进入定稿谱</button>}
    {compare&&<section aria-label="来源差异"><div className="final-actions"><label>查看 <select value={filter} onChange={e=>{setFilter(e.target.value as typeof filter);setPage(0);}}><option value="all">全部差异</option><option value="lyric">歌词字位</option><option value="pending">待定位</option><option value="instrumental">器乐段</option></select></label>
      {lastPage>0&&<><button disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>上一页</button><span>{currentPage+1} / {lastPage+1}</span><button disabled={currentPage>=lastPage} onClick={()=>setPage(currentPage+1)}>下一页</button></>}</div>
      <div className="final-diff">{differences.length?differences.slice(currentPage*10,currentPage*10+10).map(m=>{
      const a=corresponding(m,pdf),b=corresponding(m,analysis,true);
      const l=lines.find(l=>l.id===m.lyricId);
      return <button key={m.key} onClick={()=>pick(m)}>{m.time!=null?formatTime(m.time)+' · ':''}{l?l.text.slice(0,12)+(m.token?' · '+m.token:''):m.kind==='pending'?'待定位':m.section}　PDF {a?.symbol??'—'} / 分析 {b?.symbol??'—'}</button>;
    }):'这里没有待核对的位置。'}</div></section>}
    {selected&&<div className="final-picker" ref={form} role="region" aria-label="校对定稿和弦">
      <div className="final-actions">{selected.time!=null&&<button onClick={()=>listen(selected.time!)}>从 {formatTime(selected.time)} 试听</button>}
      {altPdf&&<><button onClick={()=>setSymbol(altPdf.symbol)}>用 PDF 和弦名 · {altPdf.symbol}</button>{altPdf.lyricId && altPdf.offset!=null && <button onClick={()=>{setLine(altPdf.lyricId!);setOffset(altPdf.offset!);}}>用 PDF 字位 · {altPdf.token}</button>}</>}
      {altAnalysis&&<button onClick={()=>setSymbol(altAnalysis.symbol)}>用分析和弦名 · {altAnalysis.symbol}</button>}</div>
      {selected.kind==='lyric'&&<div className="final-actions"><span>{selected.vocalOnset!=null?'人声起音 '+selected.vocalOnset.toFixed(2)+' 秒':'字词起音待试听'}</span>
        <button onClick={()=>listen(Math.max(0,(cue??selected.time??playhead)-2))}>提前两秒试听</button>
        <button onClick={()=>setCue(playhead)}>用当前播放位置</button><button onClick={()=>shiftCue(-.5)}>提前半拍</button><button onClick={()=>shiftCue(.5)}>推迟半拍</button>
        <span>换弦 {(cue??selected.time)?.toFixed(2)??'待定'} 秒</span>{selected.vocalOnset!=null&&<button onClick={()=>setCue(selected.vocalOnset!)}>对齐人声起音</button>}</div>}
      <label>和弦名<input autoFocus value={symbol} maxLength={40} onChange={e=>setSymbol(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)commit(symbol);}}/></label>
      <label>对应歌词<select value={lineId} onChange={e=>{setLine(e.target.value);setOffset(null);}}>{lines.map((l,i)=><option key={l.id} value={l.id}>{i+1} · {l.text}</option>)}</select></label>
      <div className="char-picker">{Array.from(line?.text??'').map((char,i)=><button key={i} aria-pressed={offset===i} onClick={()=>setOffset(i)}>{char===' '?'␣':char}</button>)}</div>
      {error&&<p role="alert">{error}</p>}<div className="final-actions"><button onClick={()=>commit(symbol)}>保存这一处</button>{sheet.marks.some(m=>m.key===selected.key)&&<button onClick={()=>{edit(current=>changeFinalMark(current,selected,null));select(null);}}>删除这一处</button>}<button onClick={()=>select(null)}>关闭</button></div>
    </div>}
    </>}<div className="final-reader"><FinalSheetBody project={p} rows={model.rows} activeKey={active?.key} onChoose={editing?pick:m=>{if(m.time!=null)listen(m.time);}} onTime={editing?onTime:undefined}/></div>
    {!lines.length&&!model.rows.length&&<p>导入歌词或参考 PDF，开始整理这首歌。</p>}
  </section>;
}

