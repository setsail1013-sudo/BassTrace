import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project } from './music';
import { performanceHeader } from './performance-notes';
import { readScoreStyle, scorePageCss } from './score-style';
import { keyLabel } from './project-features';
import { sheetRows } from './final-sheet';
import { FinalSheetBody, sheetCss } from './FinalSheetBody';

const escape=(value:unknown)=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function exportFinalSheet(p:Project) {
  const style=readScoreStyle(p);
  const colors=style.colors;
  const body=renderToStaticMarkup(createElement(FinalSheetBody,{project:p,rows:sheetRows(p)}));
  // Escape CSS string delimiters, line breaks and HTML end tags in a song title.
  const runningTitle=Array.from(p.title+' · '+keyLabel(p)+' · '+p.bpm+' BPM · '+p.meter)
    .map(c=> /[\p{L}\p{N} .·/♯♭-]/u.test(c)?c:'\\'+c.codePointAt(0)!.toString(16)+' ').join('');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(p.title)} · 和弦歌词谱</title><style>
  ${sheetCss}
  ${scorePageCss(p)}
  @page{@top-left{content:"${runningTitle}";font:9pt "Microsoft YaHei",sans-serif;color:#444;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@bottom-right{content:counter(page);font:9pt Arial;color:#444}}
  @page:first{@top-left{content:none}}
  *{box-sizing:border-box}body{margin:0;background:#f2f3f5;font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:var(--score-lyrics);--score-lyrics:${colors.lyrics};--score-top:${colors.top};--score-mark:${colors.mark};--score-fill:${colors.fill}}
  main{background:white;max-width:210mm;padding:12mm;margin:16px auto}.sheet-header{border-top:3px solid var(--score-top);padding-top:7pt}.sheet-header h1{font-size:24pt;line-height:1.2;margin:0 0 5pt;overflow-wrap:anywhere}.performance-meta{font-size:18pt;font-weight:650;margin:0}.performance-artist{font-size:12pt;margin:2pt 0}.performance-export-notes p{margin:3pt 0;white-space:pre-wrap;overflow-wrap:anywhere}.performance-export-notes{font-size:14pt}.performance-note.reminders{color:var(--score-mark)}
  .final-paper{font-size:${style.lyricFontSize}px}.final-paper h3{font-size:.78em;margin:8pt 0 3pt}.final-line{margin:0 0 2pt;line-height:1.4}.final-unit{line-height:1.24}
  .controls{max-width:210mm;margin:auto;display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px}.controls audio{max-width:100%;height:32px}
  @media(max-width:700px){main{padding:20px;margin:0}.final-reader{width:100%}}
  @media print{body,main{margin:0;padding:0;background:white}main{max-width:none}.controls{display:none}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}.final-paper{font-size:${style.lyricPrintSize}pt;--final-chord-size:${style.topPrintSize}pt;--final-fill-size:${style.fillPrintSize}pt}.sheet-header{break-inside:avoid}${style.printColor?'':'body{--score-lyrics:#111;--score-top:#000;--score-mark:#000;--score-fill:#000}'}}
  </style><body><div class="controls"><label>载入本机音频 <input id="track" type="file" accept="audio/*"></label><audio controls></audio><button onclick="window.print()">打印</button></div><main>${performanceHeader(p,escape)}${body}</main>
  <script>window.__scoreReady=document.fonts.ready;const audio=document.querySelector('audio');let url;document.querySelector('#track').onchange=e=>{const file=e.target.files[0];if(file){if(url)URL.revokeObjectURL(url);audio.src=url=URL.createObjectURL(file)}};document.querySelector('main').onclick=e=>{const target=e.target.closest('[data-cue],[data-start]');if(target&&audio.src){audio.currentTime=Number(target.dataset.cue??target.dataset.start);audio.play().catch(()=>{})}};</script></body></html>`;
}

