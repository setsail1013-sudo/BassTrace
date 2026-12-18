import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { formatTime, type Note, type Project } from './music';
import { bassName } from './top-track';
import { featureRunning } from './project-features';
import { bassTabText, groupTab, tabColumns, tabPositions, tabStrings } from './bass-tab';
import './bass-tab.css';

export function BassTabPreview({project, time, playing, listen, download}:{
  project:Project; time:number; playing:boolean; listen:(start:number,end:number)=>void;
  download:(text:string, name:string)=>void;
}) {
  const [draft,setDraft] = useState<Note[]|null>(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [selected,select] = useState('');
  const [first,setFirst] = useState(0);
  const [follow,setFollow] = useState(true);
  const [perPage,setPerPage] = useState(()=>matchMedia('(max-width: 900px)').matches ? 1 : 2);
  useEffect(()=>{
    const narrow=matchMedia('(max-width: 900px)');
    const change=()=>setPerPage(narrow.matches ? 1 : 2);
    narrow.addEventListener('change',change);
    return ()=>narrow.removeEventListener('change',change);
  },[]);
  const request = useRef<AbortController|null>(null);
  const source = project.stems.find(s=>s.id==='bass' && s.available)?.url;
  const ready = !!source || project.audioSource==='uploaded_bass';
  const busy = featureRunning(project);
  useEffect(()=>{
    setDraft(null);select('');setError('');setLoading(false);
    return ()=>{request.current?.abort();request.current=null;};
  },[project.id,source,project.analysis.state]);
  const bars = useMemo(()=>draft?.length ? groupTab(project,draft) : [],[draft,project]);
  const current = bars.reduce((last,bar,i)=>bar.start<=time ? i : last,0);
  const page = Math.min(Math.max(0,bars.length-1), follow && playing ? current-current%perPage : first);
  useEffect(()=>{
    if(follow && playing)setFirst(current-current%perPage);
  },[follow,playing,current,perPage]);
  const chosen = draft?.find(n=>n.id===selected);
  async function transcribe() {
    if (request.current || busy || !ready) return;
    const controller=new AbortController();
    request.current=controller;
    setLoading(true);setError('');
    try {
      const res=await fetch('/api/projects/'+project.id+'/tab/preview',{method:'POST',signal:controller.signal});
      const data=await res.json();
      if(!res.ok)throw Error(data.detail||'生成 TAB 失败，请重试。');
      if(controller.signal.aborted)return;
      const notes:Note[]=data;
      const measures=groupTab(project,notes);
      const at=measures.findIndex(b=>b.notes.length && b.end>time);
      setFirst(Math.max(0,at<0?measures.findIndex(b=>b.notes.length):at));
      setDraft(notes);select('');
    } catch(e) {
      if(!controller.signal.aborted)setError(e instanceof Error ? e.message : '生成 TAB 失败，请重试。');
    } finally {
      if(request.current===controller){request.current=null;setLoading(false);}
    }
  }
  function browse(index:number){setFirst(index);setFollow(false);}
  return <details className="bass-tab no-print">
    <summary>贝斯 TAB <span>试用</span><ChevronDown size={14}/></summary>
    <div className="bass-tab-panel">
      <div className="bass-tab-controls">
        <strong>四弦贝斯 · E A D G</strong>
        <button className="secondary" onClick={()=>void transcribe()} disabled={!ready||busy||loading}>
          {loading?'正在听取贝斯…':draft?'重新生成':'生成贝斯 TAB'}
        </button>
        {!!bars.length && <button className="text-action" onClick={()=>download(bassTabText(project.title,bars),project.title+'-Bass.tab.txt')}><Download size={14}/>下载 TAB</button>}
      </div>
      <p>{busy?'请等当前分析或对齐完成。':!ready?'请先分析歌曲并分离贝斯，或导入独立贝斯轨。':'按录音原音高推荐指法。点击品位试听，可改用同音的其他把位。调整仅保留在本次预览，需留存请下载。'}</p>
      {error&&<p role="alert">{error}</p>}
      {draft?.length===0&&<p role="status">没有找到清晰的贝斯音符，请先试听分轨。</p>}
      {!!bars.length && <>
        <div className="bass-tab-controls">
          <button aria-label="上一组小节" disabled={page===0} onClick={()=>browse(Math.max(0,page-perPage))}><ChevronLeft size={16}/></button>
          <button aria-label="下一组小节" disabled={page+perPage>=bars.length} onClick={()=>browse(page+perPage)}><ChevronRight size={16}/></button>
          <button onClick={()=>{setFirst(current);setFollow(true);}} aria-pressed={follow}>跟随播放</button>
          <span>{draft!.length} 个候选音</span>
        </div>
        <div className="bass-tab-scroll"><div className="bass-tab-row">
          {bars.slice(page,page+perPage).map(bar=>{
            const {frets,width}=tabColumns(bar);
            return <section className="bass-tab-bar" key={bar.bar} style={{minWidth:width*11+30}}>
              <button className="bass-tab-listen" onClick={()=>listen(bar.start,bar.end)}>{bar.bar?'第 '+bar.bar+' 小节':'弱起'} · {formatTime(bar.start)}</button>
              {tabStrings.map((name,s)=><div className="bass-tab-string" key={name}><b>{name}</b>
                {frets.filter(({note})=>note.string===s+1).map(({note,column})=>{
                  const label=name+' 弦 '+note.fret+' 品 · '+note.start.toFixed(2)+' 秒';
                  return <button key={note.id} title={label} aria-label={label} aria-pressed={note.id===selected}
                    aria-current={playing && time>=note.start && time<note.start+note.duration?'time':undefined}
                    style={{left:100*column/width+'%'}} onClick={()=>{
                      select(note.id);browse(page);
                      listen(Math.max(0,note.start-.08),Math.min(project.duration,note.start+Math.max(.4,note.duration)+.12));
                    }}>{note.fret}</button>;
                })}
              </div>)}
            </section>;
          })}
        </div></div>
        {chosen&&<label className="bass-tab-controls">{bassName(project,chosen.midi)}{Math.floor(chosen.midi/12)-1} · {chosen.start.toFixed(2)} 秒
          <select aria-label="替换同音指法" value={chosen.string} onChange={e=>{
            const position=tabPositions(chosen.midi).find(pos=>pos.string===Number(e.target.value));
            if(position)setDraft(notes=>notes?.map(n=>n.id===chosen.id?{...n,...position}:n)??null);
          }}>{tabPositions(chosen.midi).map(pos=><option key={pos.string} value={pos.string}>{tabStrings[pos.string-1]} 弦 · {pos.fret} 品</option>)}</select>
        </label>}
      </>}
    </div>
  </details>;
}
