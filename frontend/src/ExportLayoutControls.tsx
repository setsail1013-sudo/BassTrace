import type { ScoreStyle } from './music';

type ExportMode = 'final' | 'chart';

interface Props {
  mode: ExportMode;
  onMode: (mode: ExportMode) => void;
  style: Required<ScoreStyle>;
  onStyle: (style: Required<ScoreStyle>) => void;
}

export function ExportLayoutControls({mode, onMode, style, onStyle}: Props) {
  return <div className="score-appearance-controls">
    <label>导出谱式
      <select value={mode} onChange={event => onMode(event.target.value as ExportMode)}>
        <option value="final">演出谱 · 和弦在歌词上方</option>
        <option value="chart">小节网格谱</option>
      </select>
    </label>
    <label>纸张方向
      <select value={style.printOrientation} onChange={event => {
        const portrait = event.target.value === 'portrait';
        onStyle({...style, printPreset:'custom', printOrientation:portrait ? 'portrait' : 'landscape',
          printBarsPerRow:portrait ? 2 : 4});
      }}>
        <option value="landscape">A4 横向</option><option value="portrait">A4 纵向</option>
      </select>
    </label>
  </div>;
}
