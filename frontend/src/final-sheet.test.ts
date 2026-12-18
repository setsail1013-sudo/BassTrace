import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Project } from './music.ts';
import { mergeLyricPrevious, splitLyric } from './tracks.ts';
import { adoptSource, atWord, changeFinalMark, gridLyricParts, materializeSheet, preserveChordWordsOnMove, resolvedSheet, sheetRows } from './final-sheet.ts';
import { exportFinalSheet } from './final-sheet-export.ts';

function repeatedSong():Project {
  const lyrics = [1,10].map((start,i)=>({
    id:'verse'+i, text:'晴日舒展', start, end:i?22:10, source:'manual' as const, locked:true,
    chartSection:'副歌', order:i,
  }));
  return {
    id:'test', title:'test', artist:'', duration:22, key:'C', originalKey:'C',
    bpm:120, meter:'4/4', offset:0, beatTimes:[], sections:[], notes:[], markers:[], stems:[],
    analysis:{state:'complete',stage:'',progress:100,warnings:[]}, updatedAt:'', revision:1, isDemo:false,
    lyrics,
    chords:[0,3,6,11,13,19].map((time,i)=>({
      id:'c'+i,label:['G','Bm','Em','D','Bm','E7'][i],bar:Math.floor(time/2)+1,beat:time%2*2+1,
      source:'analysis',confidence:.9,locked:false
    })),
    lyricAlignment:{ state:'complete', stage:'', progress:100, warnings:[], error:null, lines:[],
      detectedSegments:lyrics.map((line,i)=>{
        const start=i?12:2;
        return { id:line.id, text:line.text, start, end:start+2, confidence:.9,
          words:Array.from(line.text,(text,index)=>({text,start:start+index*.5,end:start+(index+1)*.5,confidence:.9}))};
      })
    },
    manualFills:[6.2,13.1].map((start,i)=>({id:'f'+i,notes:[{id:'digit'+i,digit:3,start,end:start+.2,lines:1,octave:0}]}))
  };
}

test('repeated verses keep their own instrumental gaps and fills when LRC ends at the next verse',()=>{
  const p=repeatedSong();
  const rows=sheetRows(p);
  assert.deepEqual(rows.map(r=>[r.section,r.chords.map(c=>c.symbol),r.fills.map(f=>f.id)]),[
    ['前奏',['G'],[]],['副歌',['Bm'],[]],['间奏',['Em','D'],['f0']],['副歌',['Bm'],['f1']],['尾奏',['E7'],[]],
  ]);
  const html=exportFinalSheet(p);
  assert.equal(html.match(/class="final-name"/g)?.length,p.chords.length);
  assert.equal(html.match(/class="final-digit"/g)?.length,2);
  assert.deepEqual(rows.filter(r=>r.line).map(r=>r.line?.id),['verse0','verse1']);
});

test('low-confidence vocals do not cut off the rest of a timed line',()=>{
  const p=repeatedSong();
  p.lyricAlignment!.detectedSegments[0].words[3].confidence=.2;
  const mark=resolvedSheet(p).marks.find(m=>m.eventId==='c2')!;
  assert.deepEqual([mark.lyricId,mark.estimated],['verse0',true]);
});

test('drag alone keeps the printed character through split, merge and reload without affecting another chorus',()=>{
  const p=repeatedSong();
  const moved=preserveChordWordsOnMove(p,{...p,chords:p.chords.map(c=>c.id==='c1'?{...c,beat:2.5}:c)});
  const split=splitLyric(moved,'verse0',2,'new');
  const merged=mergeLyricPrevious(split,'new');
  for (const candidate of [moved,split,merged]) {
    const saved:Project=JSON.parse(JSON.stringify(candidate));
    const marks=resolvedSheet(saved).marks.filter(m=>m.symbol==='Bm');
    const lyricId=candidate===split?'new':'verse0';
    assert.deepEqual(marks.map(m=>[m.lyricId,m.token,m.time]),[[lyricId,'舒',2.75],['verse1','舒',13]]);
    assert.equal(gridLyricParts(saved,saved.lyrics.find(l=>l.id===lyricId)!).find(part=>part.mark?.eventId==='c1')?.text,'舒');
  }
});

test('switching to analysis never duplicates a protected legacy event or changes its manual cue',()=>{
  const p=repeatedSong();
  const m=resolvedSheet(p).marks[1];
  p.finalSheet={source:'analysis',removed:[],marks:[{
    ...atWord(m,p.lyrics[0],1),key:'analysis:2:3',manualCue:2.25,edited:true
  }]};
  const legacy=materializeSheet(p);
  const merged=adoptSource(legacy,'analysis');
  assert.equal(merged.chords.length,p.chords.length);
  assert.equal(new Set(merged.chords.map(c=>c.id)).size,p.chords.length);
  assert.deepEqual(resolvedSheet(merged).marks.filter(m=>m.eventId==='c1').map(m=>[m.time,m.token]),[[2.25,'日']]);
});

test('dragging an adopted PDF chord and using the same reference again preserves its new cue',()=>{
  const p=repeatedSong();
  p.guitarChords=[{id:'pdf',lyricId:'verse0',symbol:'Bm',charOffset:2,source:'pdf',start:3,end:4,section:'副歌',status:'candidate',bar:2,beat:3}];
  const chosen=adoptSource(p,'pdf');
  const drag=preserveChordWordsOnMove(chosen,{...chosen,chords:chosen.chords.map(c=>({...c,beat:2.5}))});
  const again=adoptSource(drag,'pdf');
  assert.deepEqual(resolvedSheet(again).marks.map(m=>[m.time,m.token]),[[2.75,'舒']]);
  const selected=resolvedSheet(again).marks[0];
  const corrected=changeFinalMark(again,selected,atWord(selected,p.lyrics[0],1));
  assert.deepEqual(resolvedSheet(corrected).marks.map(m=>[m.time,m.token]),[[2.75,'日']]);
});

test('grid renames and removals survive a normal refresh of the adopted source',()=>{
  const p=repeatedSong();
  const renamed=preserveChordWordsOnMove(p,{...p,chords:p.chords.map(c=>c.id==='c2'?{...c,label:'F#7',locked:true}:c)});
  const deleted=preserveChordWordsOnMove(renamed,{...renamed,chords:renamed.chords.filter(c=>c.id!=='c4')});
  const merged=adoptSource(deleted,'analysis');
  assert.deepEqual(resolvedSheet(merged).marks.map(m=>m.symbol),['G','Bm','F#7','D','E7']);
  assert.deepEqual(resolvedSheet(adoptSource(merged,'analysis',true)).marks.map(m=>m.symbol),['G','Bm','Em','D','Bm','E7']);
});

test('a legacy adopted cue is not recalculated from later word detections',()=>{
  const p=repeatedSong(),m=resolvedSheet(p).marks[1];
  const old:Project={...p, finalSheet:{source:'pdf',removed:[],marks:[{
    ...m,key:'pdf:verse0:2:0',edited:true,time:2.8,manualCue:null
  }]}};
  const saved=materializeSheet(old);
  const mark=resolvedSheet(saved).marks[0];
  assert.deepEqual([mark.time,mark.vocalOnset,mark.token],[2.8,3,'舒']);
});

test('only an explicit replace-all resets a hand-picked printed word to the analyzed one',()=>{
  const p=repeatedSong(),m=resolvedSheet(p).marks[1];
  const selected=changeFinalMark(p,m,atWord(m,p.lyrics[0],1));
  assert.equal(resolvedSheet(adoptSource(selected,'analysis')).marks[1].token,'日');
  assert.equal(resolvedSheet(adoptSource(selected,'analysis',true)).marks[1].token,'舒');
});
