import { Fragment, type ReactNode } from 'react';
import type { FinalMark, SheetRow } from './final-sheet';
import { timeToPosition, type Project, type ManualFillNote } from './music';

export const sheetCss = `
.final-paper{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:var(--score-lyrics,#1d1d1f);line-height:1.55}
.final-paper h3{color:var(--score-lyrics,#1d1d1f);font-size:.78em;letter-spacing:.06em;margin:1.4em 0 .38em;padding-bottom:.24em;border-bottom:1px solid #d1d5db;break-after:avoid}
.final-line{margin:0 0 .38em;line-height:1.55;overflow-wrap:anywhere;white-space:pre-wrap;break-inside:avoid}
.final-unit{display:inline-block;vertical-align:baseline;text-align:left;line-height:1.3;white-space:nowrap;break-inside:avoid}
.final-unit>span,.final-unit>button{display:block}.final-name,.final-paper button.final-name{font:700 var(--final-chord-size,.88em)/1.15 Arial,sans-serif;color:var(--score-top,#1d4ed8);background:none;border:0;min-height:0;width:auto;padding:0 .12em .08em 0;cursor:inherit}
.final-paper button.final-name[aria-current=time]{background:#1d4ed8;color:white;box-shadow:0 0 0 2px #1d4ed8}.final-paper button.final-name[aria-current=time][data-estimated]{background:#eef4ff;color:#1749a4;outline:1px dashed #1749a4;box-shadow:none}.final-paper button.final-name{cursor:pointer;border-radius:3px}.final-paper button.final-name:hover,.final-paper button.final-name:focus-visible{background:#e1edff}
.final-word{display:inline-block}.final-instrument{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25em .75em;break-inside:avoid}
.final-fill{font-size:.85em;display:flex;gap:.45em;align-items:center;flex-wrap:wrap;color:var(--score-fill,#167047);margin:.25em 0}.final-fill small{color:inherit}.final-digit{display:inline-flex;align-items:center;flex-direction:column;line-height:1.05}.final-digit i{height:.45em;line-height:.4em;font-style:normal}.final-digit b{border-bottom:var(--lines) solid currentColor}.final-digit em{font-size:.7em;color:var(--score-mark,#c62828)}
.final-pending-time{font-size:.65em;margin-left:.6em;color:#745420}.final-reader{font-size:var(--lyric-font,20px);max-width:54rem;margin:auto}
.final-unit>.final-names{display:flex;flex-wrap:wrap;align-items:baseline;gap:.22em;max-width:100%;padding-inline-end:.18em}
.final-unit{max-width:100%;white-space:normal}.final-unit .final-word{display:block;overflow-wrap:anywhere;white-space:pre-wrap}
.final-instrument{gap:.32em 0;margin:.15em 0 .48em}.final-bar{display:inline-flex;flex-wrap:wrap;align-items:baseline;column-gap:.34em;max-width:100%;padding:0 .42em;border-left:1px solid #94969d}
.final-bar small{font-size:.55em;color:var(--score-lyrics);font-variant-numeric:tabular-nums}
.final-fill{font-size:var(--final-fill-size,.85em)}.final-digit em{font-style:normal}.final-digit .dead{color:var(--score-mark)}
@media print{.final-line{break-inside:auto;orphans:2;widows:2}.final-paper .final-pending-time{display:none}}
.final-tools,.final-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0}.final-tools button,.final-actions button,.final-diff button,.final-picker button{padding:6px 10px;border:1px solid #ccd2db;border-radius:8px;background:white;color:#25272c;cursor:pointer}.final-tools button[aria-pressed=true],.final-picker button[aria-pressed=true]{background:#e7f1ff;color:#124eae;border-color:#9dc0f6}.final-diff{max-height:230px;overflow:auto;display:flex;flex-wrap:wrap;gap:6px;padding:8px}.final-picker{padding:16px;background:#f5f8fc;border:1px solid #d9e1eb;border-radius:12px;margin:10px 0}.final-picker label{display:block;margin:.4em 0}.final-picker input,.final-picker select{max-width:100%;margin-left:8px}.final-picker .char-picker{display:flex;flex-wrap:wrap}.final-picker .char-picker button{min-width:30px}.final-picker .final-actions{margin-bottom:0}
`;
function digit(note:ManualFillNote) {
  const technique=note.notation, connection=technique?.connection?.kind;
  const link=connection && ({slideUp:'↗',slideDown:'↘',hammer:'H',pull:'P',tie:'⌒'})[connection];
  return <span className="final-digit" key={note.id}><em>{technique?.accent?'>':''}{technique?.cut?'切':''}{link}</em><i>{'·'.repeat(Math.max(0,note.octave))}</i><b className={technique?.dead?'dead':undefined} style={{borderBottomStyle:note.lines===2?'double':'solid',borderBottomWidth:note.lines===2?'3px':note.lines?'1px':0}}>{technique?.dead?'×':note.digit}</b><i>{'·'.repeat(Math.max(0,-note.octave))}</i></span>;
}
export function FinalSheetBody({project,rows,onChoose,onTime,activeKey}:{project:Project;activeKey?:string;rows:SheetRow[];onChoose?:(m:FinalMark)=>void;onTime?:(id:string)=>void}) {
  function name(m:FinalMark) {
    const estimated = Boolean(onTime) && m.estimated === true;
    return onChoose?<button key={m.key} type="button" className="final-name" title={estimated?'句内字位待核对':undefined} data-estimated={estimated||undefined} aria-current={activeKey===m.key?'time':undefined} data-final-key={m.key} onClick={()=>onChoose(m)}>{m.symbol}</button>:<span key={m.key} className="final-name" data-cue={m.time??undefined}>{m.symbol}</span>;
  }
  function instrument(chords:FinalMark[]) {
    const measures=new Map<number|null,FinalMark[]>();
    for(const m of chords) {
      const bar=m.time==null?null:timeToPosition(project,m.time).bar;
      const group=measures.get(bar)??[];
      group.push(m);
      measures.set(bar,group);
    }
    return <div className="final-instrument">{Array.from(measures,([bar,group])=>
      <span className="final-bar" key={bar??'pending'}>
        {bar!=null&&<small>{bar<1?'弱起':bar+' 小节'}</small>}{group.map(name)}
      </span>)}</div>;
  }
  return <div className="final-paper">{rows.map((row,i)=>{
    const line=row.line, offsets=new Map<number,FinalMark[]>();
    for (const m of row.chords) {
      if(m.offset==null)continue;
      const group=offsets.get(m.offset)??[];
      group.push(m);
      offsets.set(m.offset,group);
    }
    const text:ReactNode[]=[];
    const chars=Array.from(line?.text??'');
    for(let i=0;i<chars.length;){
      const marks=offsets.get(i),start=i++;
      if(/[A-Za-z0-9'’]/.test(chars[start])){
        while(i<chars.length && !offsets.has(i) && /[A-Za-z0-9'’]/.test(chars[i])) i++;
      }else if(marks){
        const width=Math.ceil(marks.reduce((sum,m)=>sum+m.symbol.length,0)*.65);
        while(i<chars.length && i-start<width && !offsets.has(i) && /[\u3040-\u9fff]/u.test(chars[i])) i++;
      }
      const span=chars.slice(start,i).join('');
      text.push(marks ? <span className="final-unit" key={start}><span className="final-names">{marks.map(name)}</span><span className="final-word">{span}</span></span> : span);
    }
    return <Fragment key={line?.id??'instrument-'+i}>{(!i||rows[i-1].section!==row.section)&&<h3>{row.section.replace(/^候选(?=段落\s*\d*$)/u,'')}</h3>}
      <div className="final-line" onDoubleClick={line&&onTime?e=>{if(!(e.target as HTMLElement).closest('button'))onTime(line.id);}:undefined} data-start={line?.timePending?undefined:line?.start??row.chords[0]?.time??undefined}>
      {line ? text :instrument(row.chords)}
      {line?.timePending && onTime&&<button type="button" className="final-pending-time" onClick={()=>onTime(line.id)}>待校时</button>}
      {onTime&&onChoose&&line&&!line.timePending&&row.chords.some(m=>m.estimated)&&<button className="final-pending-time" onClick={()=>onChoose(row.chords.find(m=>m.estimated)!)}>核对字位</button>}
      {row.fills.map(g=><div className="final-fill" key={g.id}>{row.section!=='加花'&&<small>加花</small>}{g.notes.map(digit)}</div>)}</div></Fragment>;
  })}</div>;
}

