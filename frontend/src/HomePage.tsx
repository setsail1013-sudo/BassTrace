import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, CircleHelp, Disc3, FileText, FolderInput, Import, Library, MoreHorizontal, Plus, Upload, WandSparkles, X } from 'lucide-react';
import { AccountEntry } from './AccountPanel';
import { useCommandActions } from './commands';
import type { Project } from './music';
import { featureRunning } from './project-features';
import { RecordWall } from './RecordWall';

type Source = 'original' | 'uploaded_bass';
interface HomeProps {
  p: Project | null;
  preparedLyrics?: number;
  projects: Project[];
  busy: boolean;
  onFiles: (files: File[], source: Source) => void;
  onLyrics: () => void;
  onClearLyrics: () => void;
  onAnalyze: () => void;
  onOpen: (id: string) => Promise<boolean>;
  onScore: () => void;
  onBatch: () => void;
  onRestore: () => void;
}

export function HomePage({p, preparedLyrics, projects, busy, onFiles, onLyrics, onClearLyrics, onAnalyze, onOpen, onScore, onBatch, onRestore}: HomeProps) {
  const {invoke}=useCommandActions();
  const [dragging,setDragging]=useState(false);
  const [source,setSource]=useState<Source>('original');
  const [menu,setMenu]=useState<'import'|'current'|null>(null);
  const [slot,setSlot]=useState<HTMLElement|null>(null);
  const controls=useRef<HTMLDivElement>(null);
  const file=useRef<HTMLInputElement>(null);
  // Audio position ticks re-render App. Only rebuild the wall when its data changes.
  const openSong=useRef(onOpen);
  useLayoutEffect(()=>{openSong.current=onOpen;},[onOpen]);
  const openRecord=useCallback((id:string)=>openSong.current(id),[]);
  const hasSongs=projects.length>0;
  useLayoutEffect(()=>setSlot(document.getElementById('record-home-actions')), [hasSongs]);
  useEffect(()=>{
    if (!menu) return;
    function outside(e:PointerEvent|FocusEvent) {
      if (!controls.current?.contains(e.target as Node)) setMenu(null);
    }
    function close(e:KeyboardEvent) {
      if(e.key==='Escape'){
        controls.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
        setMenu(null);
      }
    }
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',close);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',close);
    };
  },[menu]);

  function action(run:()=>void) {
    setMenu(null);
    run();
  }
  const importOptions=<>
    <div className="room-format">
      <strong>导入歌曲与歌词</strong>
      <p>选择或拖入一首音频，可同时附上 LRC 或 TXT。</p>
      <select aria-label="导入音频类型" value={source} disabled={busy} onChange={e=>setSource(e.target.value as Source)}>
        <option value="original">完整原曲</option><option value="uploaded_bass">独立贝斯轨</option>
      </select>
      <button type="button" className="room-primary" disabled={busy} onClick={()=>file.current?.click()}><Upload size={16}/>{busy?'正在导入…':'选择文件'}</button>
    </div>
    <button onClick={()=>action(onLyrics)}><FileText/>粘贴或选择歌词</button>
    <button onClick={()=>action(onBatch)}><FolderInput/>批量导入音乐文件</button>
    <button onClick={()=>action(onRestore)}><Import/>恢复曲库备份</button>
  </>;
  const tools=<div className="room-actions" ref={controls}>
    <button className="room-more" title="首页菜单 · 导入歌曲与曲库" aria-label="首页菜单" aria-controls="room-actions-menu" aria-expanded={!!menu}
      onClick={()=>setMenu(menu?null:'current')}><MoreHorizontal/></button>
    {menu&&<div className="room-menu" id="room-actions-menu" key={menu}>
      {menu==='import'?<>
        <button autoFocus onClick={()=>setMenu('current')}><ArrowLeft/>返回</button>
        {importOptions}
      </>:<>
        <button autoFocus onClick={()=>setMenu('import')}><Plus/>导入歌曲</button>
        <button onClick={()=>action(()=>invoke('page.library'))}><Library/>我的曲库</button>
        {p&&<>
          <strong title={p.title}>当前工程 · {p.title}</strong>
          <button disabled={busy} onClick={()=>action(onScore)}><ArrowUpRight/>打开当前曲谱</button>
          <button disabled={busy||featureRunning(p)} onClick={()=>action(onAnalyze)}><WandSparkles/>{featureRunning(p)?'正在处理当前歌曲…':'分析当前歌曲'}</button>
        </>}
        <button onClick={()=>action(()=>invoke('commands.help'))}><CircleHelp/>快捷键与帮助</button>
        <AccountEntry/>
      </>}
    </div>}
  </div>;

  return <main className="home-page vinyl-home" onDragOver={e=>{
      if(!e.dataTransfer.types.includes('Files'))return;
      e.preventDefault();setDragging(true);
    }} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDragging(false);}}
    onDrop={e=>{
      e.preventDefault();setDragging(false);setMenu(null);
      if(!busy)onFiles(Array.from(e.dataTransfer.files),source);
    }}>
    <input ref={file} type="file" multiple disabled={busy} aria-label="导入歌曲与歌词" accept=".mp3,.wav,.flac,.m4a,.lrc,.txt" hidden
      onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';action(()=>onFiles(files,source));}}/>
    {hasSongs&&p ? <>
      {slot && createPortal(tools, slot)}
      <RecordWall projects={projects} activeId={p.id} onOpen={openRecord}/>
    </> : <section className="room-empty">
      <div className="room-empty-jacket"><Disc3/><span>BassTrace</span></div>
      <div className="room-menu">{importOptions}</div>
    </section>}
    {!!preparedLyrics&&<div className="room-staged">
      <button onClick={onLyrics}><FileText size={16}/>下一首已暂存 {preparedLyrics} 句歌词</button>
      <button onClick={onClearLyrics} aria-label="清除暂存歌词" title="清除暂存歌词"><X size={16}/></button>
    </div>}
    {dragging&&<div className="room-drop"><Upload/>松开导入{source==='original'?'原曲':'独立贝斯轨'}与歌词</div>}
  </main>;
}
