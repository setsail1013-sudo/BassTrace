import type { Project } from './music';

// Ink, paper, midtone and accent for each of the six local sleeve designs.
const inks = [
  ['#082d39','#f9ecc9','#009999','#fc642f'], ['#102544','#ffddaa','#406592','#ef8352'],
  ['#aa3321','#fff1ca','#ff812a','#3c2622'], ['#eee4cb','#172733','#172733','#d7482f'],
  ['#28214c','#f4e7ef','#6e59a7','#f47982'], ['#9c2830','#ffe6b3','#ed8141','#251f29'],
] as const;

export type RecordSong = Pick<Project, 'id'|'title'|'artist'>;
export function recordDesign(id: string) {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  hash = (hash ^ (hash >>> 16)) >>> 0;
  const theme = hash % inks.length;
  const dusk = theme === 0 && (hash & 2) !== 0;
  const [base, ink, mid, accent] = dusk
    ? ['#352446','#fff1d4','#bc6599','#f4ad50'] : inks[theme];
  return {theme, base, ink, mid, accent, dusk, seed:hash,
    serial: 'BT–' + (hash % 10000).toString().padStart(4, '0')};
}

export type BrowseState = { focus: string; selected: string | null };
export function browse(songs: RecordSong[], state: BrowseState, delta: number): BrowseState {
  if (!songs.length) return {focus:'',selected:null};
  const current = Math.max(0, songs.findIndex(s=>s.id===state.focus));
  const focus = songs[((current+delta)%songs.length+songs.length)%songs.length].id;
  return {focus,selected: state.selected ? focus : null};
}

// Window the expensive artwork, but keep the full shelf keyboard accessible.
// Use each id only once, including when the library has an even number of songs.
export function neighboringRecords(count: number, center: number) {
  if (!count) return [];
  const first = Math.min(4, Math.floor((count-1)/2));
  return Array.from({length:Math.min(count,9)}, (_,i)=>{
    const offset = i-first;
    return { index:(center+offset+count)%count, offset };
  });
}

export function trackFacts(p: Project) {
  const details: string[] = [];
  if (p.artist.trim()) details.push(p.artist);
  if (p.isDemo || p.keyAnalysis?.confirmed || p.keyAnalysis?.detectedKey) details.push(p.key);
  if (p.bpm > 0 && (p.isDemo || p.analysis.state==='complete' || p.beatTimes.length>1 || p.bpm!==96)) {
    details.push(Number(p.bpm.toFixed(1))+' BPM');
  }
  return details;
}
