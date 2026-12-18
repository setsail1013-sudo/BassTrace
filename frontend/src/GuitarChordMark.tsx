import type { PlacedGuitarChord } from './guitar-chords';

/** One guitar symbol above a lyric character. Candidates say 待校对 and are not accepted. */
export function GuitarChordMarkButton({ mark, onEdit }: { mark: PlacedGuitarChord; onEdit: (id: string) => void }) {
  const candidate = mark.status === 'candidate';
  return <button
    type="button"
    className={'guitar-chord-mark' + (candidate ? ' is-candidate' : mark.status === 'manual' ? ' is-manual' : ' is-confirmed')}
    data-guitar-chord-id={mark.id}
    data-lyric-id={mark.lyricId}
    data-char-offset={mark.charOffset}
    data-lyric-token={mark.token}
    data-status={mark.status}
    data-accepted={candidate ? 'false' : 'true'}
    aria-label={candidate ? `${mark.symbol} 待校对，尚未人工核对` : `${mark.symbol} ${mark.label}`}
    title={candidate ? `${mark.symbol} · 待校对，尚未人工核对` : `${mark.symbol} · ${mark.label}`}
    onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); onEdit(mark.id); }}
  >
    <span className="guitar-chord-symbol">{mark.symbol}</span>
  </button>;
}
