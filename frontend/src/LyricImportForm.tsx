import { useState, type FormEvent } from 'react';
import { Check, Upload } from 'lucide-react';
import { readLyricText, type LyricInput } from './song-import';

export function LyricImportForm({staging, initial, onApply}: {
  staging: boolean;
  initial?: LyricInput | null;
  onApply: (input: LyricInput) => Promise<void>;
}) {
  const [text,setText] = useState(initial?.originalText ?? '');
  const [error,setError] = useState('');
  const [submitting,setSubmitting] = useState(false);
  const input = readLyricText(text);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try { await onApply(input); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setSubmitting(false); }
  }
  return <form onSubmit={submit}>
    <label className="file-label"><Upload size={14}/>读取 LRC / TXT
      <input type="file" accept=".lrc,.txt" hidden onChange={async e=>{
        const file=e.target.files?.[0];
        if(file) try {setText(readLyricText(await file.text(),file.name).originalText);setError('');}
        catch (err) {setError(err instanceof Error?err.message:'无法读取歌词文件。');}
        if(e.target)e.target.value='';
      }}/>
    </label>
    <textarea className="lyrics-input" aria-label="歌词正文" rows={9} required value={text}
      onChange={e=>setText(e.target.value)} placeholder="粘贴带时间的 LRC 或每行一句的歌词"/>
    <p className="quiet-hint">{input.format==='lrc'?'LRC · 保留每句的时间标签':'TXT · 根据人声对齐每句歌词'}{staging?'，选择音频后一起导入。':'，应用到当前歌曲。'}</p>
    {error&&<p role="alert" className="form-error">{error}</p>}
    <button className="primary wide" type="submit" disabled={submitting||!text.trim()}><Check size={16}/>{staging?'为下一首暂存歌词':'导入歌词'}</button>
  </form>;
}
