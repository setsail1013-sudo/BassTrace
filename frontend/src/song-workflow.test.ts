import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lyricPayload, readLyricText, songFiles } from './song-import';
import { mergeAnalysisView } from './analysis-view';
import { remapHarmony } from './tempo';
import { chordTime, type Project, type Note, type Chord } from './music';
import { bassTabText, groupTab, tabColumns, tabPositions } from './bass-tab';
import { browse, neighboringRecords, recordDesign, trackFacts } from './record-room';

const chord = (id:string,beat:number):Chord=>({id,bar:1,beat,label:'G',locked:false,source:'analysis',confidence:.6});
const song = ():Project=>({
  id:'test',title:'Test',artist:'',key:'D',originalKey:'D',isDemo:false,duration:16,
  bpm:120,meter:'4/4',beatTimes:[],offset:0,updatedAt:'',revision:1,sections:[],notes:[],markers:[],stems:[],
  chords:[chord('A',1),chord('B',4)],lyrics:[],analysis:{stage:'',progress:0,state:'idle',warnings:[]},
});
const layout={rowWidth:800,barsPerRow:4,fontSize:20};

test('record wall wraps the browse position and only follows an existing selection',()=>{
  const items=['a','b','c'].map(id=>({...song(),id}));
  const start={focus:'a',selected:null};
  assert.deepEqual(browse(items,start,-1),{focus:'c',selected:null});
  assert.deepEqual(browse(items,{focus:'c',selected:'c'},1),{focus:'a',selected:'a'});
  assert.deepEqual(browse([],start,1),{focus:'',selected:null});
  assert.deepEqual(neighboringRecords(0,0),[]);
  for(const count of [1,2,3,4,8,9,10,1000]){
    const window=neighboringRecords(count,count-1);
    assert.equal(window.length,Math.min(count,9));
    assert.equal(new Set(window.map(item=>item.index)).size,window.length);
    assert.equal(window.find(item=>item.offset===0)?.index,count-1);
    assert.ok(window.every(item=>item.index>=0&&item.index<count));
  }
});

test('cover printing is stable and does not label unknown key or tempo as detected',()=>{
  const item={...song(),bpm:96,key:'C',artist:'乐队'};
  assert.deepEqual(trackFacts(item),['乐队']);
  assert.deepEqual(trackFacts({...item,beatTimes:[0,.625]}),['乐队','96 BPM']);
  const print=recordDesign(item.id);
  assert.equal(print.serial,'BT–1173');
  assert.equal(print.theme,1);
});

test('combined file picker accepts either order and refuses ambiguous pairs',()=>{
  const mp3={name:'音乐.MP3'} as File, lrc={name:'歌词.LRC'} as File;
  assert.deepEqual(songFiles([lrc,mp3]),{audio:mp3,lyrics:lrc});
  assert.equal(songFiles([mp3]).audio,mp3);
  assert.equal(songFiles([lrc]).lyrics,lrc);
  assert.throws(()=>songFiles([mp3,mp3]));
  assert.throws(()=>songFiles([lrc,lrc]));
  assert.throws(()=>songFiles([{name:'乐谱.pdf'} as File]));
  assert.throws(()=>readLyricText('[ti:只有标题]','无时间.lrc'),/时间标签/);
});
test('LRC timestamps stay locked, repeated lines are independent and provisional TXT keeps its words',()=>{
  const timed=lyricPayload(song(),readLyricText('\uFEFF[00:01.5][00:08.12]重复一句\n[00:11.00]下一句'),layout);
  assert.deepEqual(timed.lyrics.map(l=>l.start),[1.5,8.12,11]);
  assert.equal(new Set(timed.lyrics.map(l=>l.id)).size,3);
  assert.ok(timed.lyrics.every(l=>l.locked && !l.timePending));
  assert.throws(()=>lyricPayload(song(),readLyricText('[01:00.00]太晚'),layout));
  const lines=['重复一句','另一句','重复一句'];
  for(const rowWidth of [1,800]){
    const txt=lyricPayload(song(),readLyricText(lines.join('\n')),{...layout,rowWidth});
    assert.deepEqual(txt.lyrics.map(l=>l.text),lines);
    assert.ok(txt.lyrics.every(l=>!l.locked && l.timePending));
    assert.ok(txt.lyrics.every(l=>l.start>=0 && l.end<=16));
    assert.ok(txt.lyrics.every(l=>l.end>l.start));
  }
});
test('changing meter and first beat retains pickup time, PDF word and comparison candidates',()=>{
  const p=song();
  p.finalSheet={gridVersion:1,source:'pdf',analysisChords:p.chords,marks:[],removed:['deleted']};
  p.guitarChords=[{id:'pdf',section:null,symbol:'G',lyricId:'l',charOffset:2,start:1.5,end:2,bar:1,beat:4,source:'pdf',status:'candidate'}];
  const remapped=remapHarmony(p,{...p,meter:'3/4',offset:.2});
  assert.equal(remapped.chords[0].pickupTime,0);
  assert.deepEqual(remapped.finalSheet?.removed,['deleted']);
  assert.equal(chordTime(remapped,remapped.finalSheet!.analysisChords![1]),1.5);
  assert.equal(remapped.guitarChords![0].charOffset,2);
  assert.ok(remapped.guitarChords![0].beat!<4);
  const back=remapHarmony(remapped,{...remapped,offset:0,meter:'4/4'});
  assert.equal(back.chords[0].pickupTime,null);
  assert.equal(back.guitarChords![0].beat,4);
});
test('ongoing edits survive asynchronous harmony and text recognition',()=>{
  const base=song();
  base.lyrics=lyricPayload(base,readLyricText('测试一句\n下一句'),layout).lyrics;
  const edited:Project={...base,title:'已校正',chords:[{...base.chords[1],beat:3,label:'Bm',locked:true}],
    lyrics:[{...base.lyrics[0],text:'手动校正'},base.lyrics[1]]};
  const incoming:Project={...base,chords:[...base.chords,chord('C',2)],revision:2,
    lyrics:base.lyrics.map((l,i)=>({...l,start:5+3*i,end:7+3*i,timePending:false}))};
  const merged=mergeAnalysisView(edited,incoming,base);
  assert.equal(merged.title,'已校正');
  assert.deepEqual(merged.chords.map(c=>[c.id,c.label,c.beat]),[['C','G',2],['B','Bm',3]]);
  assert.equal(merged.lyrics[0].text,'手动校正');
  assert.equal(merged.lyrics[1].start,8);
});
test('new analysis IDs cannot replace a just-pinned word or resurrect a deleted chord',()=>{
  const before=song();
  const local:Project={...before,chords:[before.chords[1]],lyricAnchors:[
    {id:'print',track:'chords',eventId:'B',lyricId:'line',startOffset:0,endOffset:1,text:'舒',disabled:false},
  ]};
  const incoming={...before,chords:[chord('new-A',1),chord('new-C',2),chord('new-B',4)]};
  const merged=mergeAnalysisView(local,incoming,before);
  assert.deepEqual(merged.chords.map(c=>c.id),['new-C','B']);
  assert.equal(merged.lyricAnchors?.[0].eventId,'B');
});
test('bass TAB keeps the pickup and a rapid phrase on the variable 6/8 grid, with a playable alternate position',()=>{
  const p={...song(),offset:.5,meter:'6/8',beatTimes:[.5,.7,.9,1.2,1.5,1.7,2,2.25]};
  const notes:Note[]=[0,.5,1.98,1.99,2].map((start,i)=>({id:String(i),midi:43,start,duration:.1,
    string:1,fret:0,source:'analysis',locked:false,confidence:.4}));
  const bars=groupTab(p,notes);
  assert.deepEqual(bars.slice(0,3).map(bar=>bar.notes.length),[1,3,1]);
  const positions=tabPositions(43);
  assert.deepEqual(positions[1],{string:2,fret:5});
  const {frets}=tabColumns(bars[1]);
  assert.ok(frets[2].column-frets[1].column>=3);
  const text=bassTabText('测试',bars);
  assert.equal(text.split('\r\n').filter(line=>line.startsWith('G|')).join('').match(/0/g)?.length,5);
  assert.match(text,/弱起/);
});
