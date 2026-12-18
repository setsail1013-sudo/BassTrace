import { parseLrc, type Project, type Lyric } from './music';
import { packTxtLyrics, type PackLyricsOptions } from './tracks';

export type LyricInput = { originalText: string; format: 'lrc' | 'txt' };

export function readLyricText(text: string, fileName=''): LyricInput {
  const originalText = text.replace(/^\uFEFF/, '');
  const timed=/\[\d+:\d{1,2}(?:[.:]\d{1,3})?\]/.test(originalText);
  if(!timed && /\.lrc$/i.test(fileName))throw new Error('这份 LRC 没有时间标签。若只有歌词正文，可粘贴文字或使用 TXT。');
  return { originalText, format: timed ? 'lrc' : 'txt' };
}

export function lyricPayload(project: Project, input: LyricInput, options: PackLyricsOptions) {
  const { originalText, format } = input;
  let lines: Lyric[];
  if (format === 'lrc') {
    lines = parseLrc(originalText, project.duration);
  } else {
    try {
      lines = packTxtLyrics(project, originalText, options);
    } catch (error) {
      // Text without timings can still be aligned when it does not fit the visual grid.
      if (!(error instanceof RangeError)) throw error;
      // Compress only the provisional layout. Never mark these positions as
      // vocal onsets, or stack every unplaced line at the start of the song.
      const raw=originalText.split(/\r\n|\r|\n/).filter(s=>s.trim());
      const widths=raw.map(s=>Math.max(1,Array.from(s).length));
      const unit=project.duration/Math.max(1,widths.reduce((sum,w)=>sum+w,0));
      let cursor=0;
      lines=raw.map((text,order)=>{
        const start=cursor;
        cursor=Math.min(project.duration,cursor+widths[order]*unit);
        return {id:crypto.randomUUID(),text,order,start,end:cursor,source:'analysis',locked:false};
      });
    }
  }
  if (!lines.length) throw new Error(format === 'lrc' ? '没有找到歌曲时长内的有效 LRC 歌词。' : '请至少填写一句歌词。');
  const lyrics = lines.map((line,order) => ({
    ...line, order, locked: format === 'lrc', timePending: format === 'txt',
  }));
  return { ...input, lyrics };
}

export function songFiles(files: File[]) {
  const audio = files.filter(file => /\.(mp3|m4a|wav|flac)$/i.test(file.name));
  const lyrics = files.filter(file => /\.(lrc|txt)$/i.test(file.name));
  if (audio.length > 1 || lyrics.length > 1 || audio.length + lyrics.length !== files.length)
    throw new Error('每次请选择一首 MP3、WAV、FLAC 或 M4A，可同时选择一份 LRC 或 TXT 歌词。');
  return { audio: audio[0], lyrics: lyrics[0] };
}
