import { beatsPerBar, makeGrid, type Note, type Project } from './music';

export const tabStrings = ['G', 'D', 'A', 'E'];
export function tabPositions(midi: number) {
  return [43, 38, 33, 28].flatMap((open, i) => {
    const fret = midi - open;
    return Number.isInteger(fret) && fret >= 0 && fret <= 24 ? [{string: i + 1, fret}] : [];
  });
}

export type TabBar = { bar: number; start: number; end: number; notes: Note[] };

/** Preserve absolute note times, including notes before the first downbeat. */
export function groupTab(p: Project, notes: Note[]): TabBar[] {
  const beats = makeGrid(p), size = beatsPerBar(p);
  const bars: TabBar[] = [];
  if (beats[0] > 0) bars.push({bar: 0, start: 0, end: Math.min(p.duration, beats[0]), notes: []});
  for (let i = 0; i < beats.length && beats[i] < p.duration - 1e-8; i += size) {
    const end = Math.min(p.duration, beats[i+size] ?? p.duration);
    if (end > 0) bars.push({bar: 1 + i/size, start: Math.max(0, beats[i]), end, notes: []});
  }
  let row = 0;
  for (const note of [...notes].sort((a,b)=>a.start-b.start)) {
    while (row < bars.length && note.start >= bars[row].end) row++;
    if (bars[row] && note.start >= bars[row].start) bars[row].notes.push(note);
  }
  return bars;
}

// Use the same spacing rules on screen and in a portable plain-text draft.
export function tabColumns(bar: TabBar) {
  let cursor = 1;
  const frets = bar.notes.map(note=>{
    const column = Math.max(cursor, 1 + Math.round((note.start-bar.start)/(bar.end-bar.start)*15));
    cursor = column + Math.max(3, String(note.fret).length + 1);
    return {note, column};
  });
  return {frets, width: Math.max(19, cursor)};
}
export function bassTabText(title: string, bars: TabBar[]) {
  const lines = [title+' · 贝斯 TAB 初稿', '原音高 · E A D G · 数字为建议品位，节奏请以录音为准。'];
  for (let i=0; i<bars.length; i+=4) {
    const row=bars.slice(i,i+4);
    const blocks=row.map(tabColumns);
    lines.push('', '  '+row.map((bar,i)=>{
      const label=bar.bar===0?'弱起':'第 '+bar.bar+' 小节';
      const width=label.length+(bar.bar===0?2:3);
      return label+' '.repeat(Math.max(0,blocks[i].width+1-width));
    }).join('').trimEnd());
    tabStrings.forEach((name,s)=>{
      const measures=blocks.map(({frets,width})=>{
        let text='';
        for(const {note,column} of frets) {
          if(note.string===s+1) text=text.padEnd(column,'-')+note.fret;
        }
        return text.padEnd(width,'-');
      });
      lines.push(name+'|'+measures.join('|')+'|');
    });
  }
  return lines.join('\r\n');
}
