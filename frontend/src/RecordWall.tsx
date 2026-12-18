import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Project } from './music';
import { RecordSleeve } from './RecordSleeve';
import { browse, neighboringRecords, recordDesign, trackFacts, type BrowseState } from './record-room';

type Props = { projects:Project[]; activeId:string; onOpen:(id:string)=>Promise<boolean> };
type Variables = CSSProperties & Record<`--${string}`,string|number>;
const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const nameOf=(song:Project)=>[song.title,song.artist].filter(Boolean).join(' · ');

function tilt(e:ReactPointer<HTMLButtonElement>) {
  if(e.pointerType!=='mouse'||e.buttons||reduced()) return;
  const node=e.currentTarget, box=node.getBoundingClientRect();
  const x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;
  node.style.setProperty('--tilt-x', (0.5-y)*8+'deg');
  node.style.setProperty('--tilt-y', (x-0.5)*10+'deg');
  node.style.setProperty('--shine', x*100+'%');
}

export const RecordWall=memo(function RecordWall({projects,activeId,onOpen}:Props) {
  const [state,setState]=useState<BrowseState>({focus:activeId,selected:null});
  const [tip,setTip]=useState<{x:number;label:string}|null>(null);
  const index=projects.findIndex(s=>s.id===state.focus);
  const current=index<0?Math.max(0,projects.findIndex(s=>s.id===activeId)):index;
  const song=projects[current],selected=state.selected===song.id;
  const design=recordDesign(song.id);
  const gallery=useRef<HTMLDivElement>(null);
  const shelf=useRef<HTMLDivElement>(null);
  const center=useRef<HTMLButtonElement>(null);
  const liftFrom=useRef<DOMRect|null>(null);
  const opening=useRef(false);
  const drag=useRef<{x:number;y:number;id:number;dx:number}|null>(null);
  const lastScroll=useRef(-Infinity);
  const suppressClick=useRef(false);

  function step(delta:number) {
    setTip(null);
    setState(prev=>browse(projects,prev,delta));
  }
  function clear() {
    setState(prev=>prev.selected?{...prev,selected:null}:prev);
    setTip(null);
  }
  async function activate(id:string, spine?:HTMLButtonElement) {
    if(opening.current) return;
    if(state.selected===id) {
      opening.current=true;
      try { await onOpen(id); }
      finally { opening.current=false; }
      return;
    }
    // When clicking a face-up cover, slide it directly into place. Only
    // records picked from the shelf need to travel up from a narrow spine.
    liftFrom.current=spine?.firstElementChild?.getBoundingClientRect()??null;
    setTip(null);
    setState({focus:id,selected:id});
  }

  useEffect(()=>{
    if(index<0) setState({focus:song.id,selected:null});
  },[index,song.id]);

  useEffect(()=>{
    if(!selected) return;
    function escape(event:KeyboardEvent) {
      if(event.key!=='Escape'||event.isComposing||event.defaultPrevented||
         document.querySelector('[role="dialog"],.room-menu,.listen-dock[data-open=true],.command-panel')) return;
      clear();
    }
    document.addEventListener('keydown',escape);
    return ()=>document.removeEventListener('keydown',escape);
  },[selected]);

  useLayoutEffect(()=>{
    const rail=shelf.current!;
    const item=rail.querySelector<HTMLElement>('[data-current=true]');
    if(item) {
      const box=item.getBoundingClientRect(), bounds=rail.getBoundingClientRect();
      if(box.left<bounds.left||box.right>bounds.right)rail.scrollBy({
        left:box.left+box.width/2-bounds.left-bounds.width/2,behavior:reduced()?'instant':'smooth'
      });
    }
    // Animate the actual button from the spine. There is no second clickable copy.
    const start=liftFrom.current, target=center.current;
    liftFrom.current=null;
    if(!start||!target||!selected||reduced()||!target.offsetWidth) return;
    const wall=gallery.current!.getBoundingClientRect();
    const size=target.offsetWidth;
    const x=start.left+start.width/2-wall.left-wall.width/2;
    const y=start.top+start.height/2-wall.top-wall.height/2;
    const track=target.parentElement!;
    track.classList.add('is-lifting');
    const lift=target.animate([
      {transform:`translate(-50%,-50%) translate(${x}px,${y}px) scale(${start.width/size},${start.height/size})`,filter:'brightness(.78)'},
      {transform:`translate(-50%,-50%) translate(${x*.44}px,${y*.28}px) scale(.53,.79) rotate(-4deg)`,offset:.44},
      {transform:'translate(-73%,-50%)',filter:'brightness(1)'}
    ],{duration:650,easing:'cubic-bezier(.22,.72,.25,1)'});
    lift.onfinish=()=>track.classList.remove('is-lifting');
    return ()=>{
      lift.cancel();
      track.classList.remove('is-lifting');
    };
  },[selected,song.id]);

  useEffect(()=>{
    // Scope wheel handling to the covers so scrolling elsewhere still moves the page.
    const area=gallery.current!, rail=shelf.current!;
    function flip(e:WheelEvent) {
      if(e.ctrlKey||projects.length<2) return;
      const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;
      if(!d)return;
      e.preventDefault();
      if(Math.abs(d)<(e.deltaMode?1:7)||e.timeStamp-lastScroll.current<235) return;
      lastScroll.current=e.timeStamp;
      step(Math.sign(d));
    }
    function scrollShelf(e:WheelEvent) {
      if(e.ctrlKey||rail.scrollWidth<=rail.clientWidth||Math.abs(e.deltaX)>Math.abs(e.deltaY)) return;
      e.preventDefault();rail.scrollLeft+=e.deltaY*(e.deltaMode?30:1);
    }
    area.addEventListener('wheel',flip,{passive:false});
    rail.addEventListener('wheel',scrollShelf,{passive:false});
    return ()=>{
      area.removeEventListener('wheel',flip);
      rail.removeEventListener('wheel',scrollShelf);
    };
  },[projects]);

  function startDrag(e:ReactPointer<HTMLDivElement>) {
    if(!e.isPrimary||e.button!==0)return;
    suppressClick.current=false;
    drag.current={x:e.clientX,y:e.clientY,id:e.pointerId,dx:0};
  }
  function moveDrag(e:ReactPointer<HTMLDivElement>) {
    const d=drag.current;
    if(!d||d.id!==e.pointerId) return;
    if(e.pointerType==='mouse'&&!(e.buttons&1)) {
      drag.current=null;
      return;
    }
    const dx=e.clientX-d.x;
    if(!suppressClick.current){
      if(Math.abs(e.clientY-d.y)>8&&Math.abs(e.clientY-d.y)>Math.abs(dx)) {
        drag.current=null;
        suppressClick.current=true;
        return;
      }
      if(Math.abs(dx)<8) return;
      suppressClick.current=true;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.classList.add('is-scrubbing');
    }
    d.dx=dx;
    if(!reduced() && projects.length>1)
      e.currentTarget.style.setProperty('--pan',Math.max(-170,Math.min(170,dx*.68))+'px');
  }
  function finishDrag(e:ReactPointer<HTMLDivElement>) {
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    drag.current=null;
    e.currentTarget.classList.remove('is-scrubbing');
    e.currentTarget.style.removeProperty('--pan');
    if(e.type!=='pointercancel'&&Math.abs(d.dx)>27&&projects.length>1){
      step(-Math.sign(d.dx)*Math.min(projects.length-1,Math.max(1,Math.round(Math.abs(d.dx)/156))));
    }
  }

  function preview(button:HTMLButtonElement, project:Project) {
    const item=button.getBoundingClientRect();
    const box=shelf.current!.parentElement!.getBoundingClientRect();
    const x=item.left+item.width/2-box.left;
    setTip({x,label:nameOf(project)});
  }

  const count=projects.length;
  const facts=trackFacts(song);
  return <section className="record-wall" aria-label="我的唱片收藏" data-selected={selected}
      style={{'--label-color':design.accent,'--glow':design.mid} as Variables}
      onClick={e=>{if(!(e.target as Element).closest('button')&& !e.defaultPrevented)clear();}}>
    <div className="record-gallery" role="group" aria-label="横向浏览封面" ref={gallery}
       onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={finishDrag}
       onPointerLeave={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))drag.current=null;}}
       onClickCapture={e=>{if(suppressClick.current&&e.detail!==0){e.stopPropagation();suppressClick.current=false;}}}
       onKeyDown={e=>{if(e.repeat&&e.key==='Enter')e.preventDefault();}}>
      <div className="record-track">
        {neighboringRecords(count,current).map(({index:i,offset})=>{
          const item=projects[i], distance=Math.abs(offset);
          const out=selected&&!distance;
          const shift=distance===0?(out?-23:0):Math.sign(offset)*([0,90,156,211,262][distance]+(selected?23:0));
          const style:Variables={
            '--offset':shift+'%', '--angle':-Math.sign(offset)*(distance===1?27:37)+'deg',
            '--size':[1,.77,.64,.55,.5][distance], zIndex:8-distance
          };
          return <button className="record-cover" data-project-id={item.id} data-distance={distance}
            ref={distance===0?center:null} key={item.id} style={style}
            tabIndex={distance===0?0:-1} aria-pressed={out}
            aria-label={(out?'进入曲谱编辑':'选中唱片')+' · '+nameOf(item)}
            onPointerMove={tilt} onClick={()=>void activate(item.id)}>
            <span className="pressing" aria-hidden="true"><span/></span>
            <span className="record-jacket"><RecordSleeve id={item.id} title={item.title} artist={item.artist}/></span>
          </button>;
        })}
      </div>
    </div>
    <div className="record-caption">
      {count>1&&<button className="room-arrow" aria-label="上一张唱片" onClick={()=>step(-1)}><ChevronLeft/></button>}
      <div className="record-name" aria-live="polite" aria-atomic="true" key={song.id}>
        <h1 title={song.title}>{song.title}</h1>
        {!!facts.length&&<div>{facts.map((fact,i)=><span key={i} title={fact}>{fact}</span>)}</div>}
      </div>
      {count>1&&<button className="room-arrow" aria-label="下一张唱片" onClick={()=>step(1)}><ChevronRight/></button>}
    </div>
    <div className="room-choice">
      {selected?<><button className="record-open room-primary" onClick={()=>void activate(song.id)}>进入曲谱编辑<ArrowUpRight size={17}/></button>
        <button className="record-close" aria-label="收回唱片" title="收回唱片 · Esc" onClick={clear}><X size={17}/></button></>
        : <span className="room-index">{String(current+1).padStart(2,'0')} <i/> {String(count).padStart(2,'0')}</span>}
    </div>
    <div className="shelf-case">
      <div className="record-shelf" ref={shelf} role="group" aria-label="唱片架"
        onScroll={()=>setTip(null)} onPointerLeave={()=>setTip(null)}
        onKeyDown={e=>{if(e.repeat&&e.key==='Enter')e.preventDefault();}}>
        {projects.map((item,i)=>{
          const look=recordDesign(item.id);
          const out=item.id===state.selected;
          const spine:Variables={'--paper':look.base,'--print':look.ink,'--foil':look.accent,
            '--trim':look.seed%8+'px','--lean':((look.seed%7)-3)*.18+'deg'};
          return <button key={item.id} className="record-spine" data-project-id={item.id} data-current={i===current}
              aria-pressed={out} aria-label={(out?'进入曲谱编辑':'抽出唱片')+' · '+nameOf(item)}
              style={spine} onPointerEnter={e=>{if(e.pointerType==='mouse')preview(e.currentTarget,item);}}
              onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))preview(e.currentTarget,item);}}
              onPointerLeave={()=>setTip(null)} onBlur={()=>setTip(null)}
              onClick={e=>void activate(item.id,e.currentTarget)}>
            <span className="spine-print"><small>{String(i+1).padStart(2,'0')}</small><b>{item.title}</b>
              {item.artist&&<em>{item.artist}</em>}<i/></span>
          </button>;
        })}
      </div>
      {tip&&<div className="record-tip" aria-hidden="true" style={{'--point':tip.x+'px'} as Variables}><span>{tip.label}</span></div>}
      <div className="walnut" aria-hidden="true"><i/><i/></div>
    </div>
  </section>;
});
