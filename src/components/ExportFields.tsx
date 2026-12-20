import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff } from 'lucide-react';
import { PRESET_NAMES } from '../core/colors';
import type { GridDoc } from '../core/types';
import { store } from '../store/EditorStore';
import styles from './ExportPanel.module.css';

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (n: number) => void;
  testid: string;
  title?: string;
}

/** 正整数输入：仅在合法时提交；非法输入在原处提示并保留已填文本 */
export function NumberField({ label, value, min, max, onCommit, testid, title }: NumberFieldProps): JSX.Element {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const trimmed = text.trim();
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
  const valid = Number.isInteger(parsed) && parsed >= min && parsed <= max;

  return (
    <label className="field" title={title}>
      {label}
      <input
        className={`input ${valid ? '' : 'inputError'}`}
        inputMode="numeric"
        value={text}
        data-testid={testid}
        aria-invalid={valid ? undefined : true}
        onChange={(e) => {
          const raw = e.target.value;
          setText(raw);
          const t = raw.trim();
          if (/^\d+$/.test(t)) {
            const n = Number(t);
            if (Number.isInteger(n) && n >= min && n <= max) onCommit(n);
          }
        }}
      />
      {!valid && (
        <span className="errorText" data-testid={`${testid}-error`}>
          请输入 {min}–{max} 的整数
        </span>
      )}
    </label>
  );
}

interface LegendEditorProps {
  doc: GridDoc;
  usedCounts: Map<string, number>;
  markUsedCounts: Map<string, number>;
}

export function LegendEditor({ doc, usedCounts, markUsedCounts }: LegendEditorProps): JSX.Element {
  const settings = doc.export;
  const entries = doc.legend;

  return (
    <section className={styles.group} aria-label="图例设置">
      <h2 className={styles.groupTitle}>图例</h2>
      <div className={styles.checkGrid}>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            data-testid="export-show-legend"
            checked={settings.showLegend}
            onChange={(e) => store.updateExport({ showLegend: e.target.checked })}
          />
          显示图例
        </label>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            data-testid="export-show-counts"
            checked={settings.showCounts}
            onChange={(e) => store.updateExport({ showCounts: e.target.checked })}
          />
          显示数量
        </label>
      </div>
      <p className="hint">
        只输出范围内实际使用、已填写说明且开启显示的颜色；顺序即下方顺序。未填写说明的项目默认不输出。
      </p>
      <div className={styles.legendList} data-testid="legend-list">
        {entries.map((entry, index) => {
          const color = doc.palette.find((c) => c.id === entry.colorId);
          if (!color) return null;
          const usage = usedCounts.get(entry.colorId) ?? 0;
          const name = PRESET_NAMES[entry.colorId];
          const display = name ? `${name} ${color.hex}` : color.hex;
          const rowClass = `${styles.legendRow} ${entry.visible ? '' : styles.legendHidden}`;
          return (
            <div key={entry.colorId} className={rowClass} data-testid={`legend-row-${entry.colorId}`}>
              <span className={styles.legendSwatch} style={{ background: color.hex }} title={display} aria-hidden="true" />
              <input
                type="text"
                className={`input ${styles.legendInput}`}
                aria-label={`${display} 的图例说明`}
                placeholder="说明（留空不输出）"
                value={entry.label}
                maxLength={500}
                data-testid={`legend-label-${entry.colorId}`}
                onChange={(e) => store.updateLegendLabel(entry.colorId, e.target.value)}
              />
              <span className={styles.legendUsage} title="导出范围内的使用数量">
                {usage > 0 ? `${usage} 格` : '未使用'}
              </span>
              <button
                type="button"
                className={styles.miniBtn}
                title={entry.visible ? '点击隐藏此图例项' : '点击显示此图例项'}
                aria-label={entry.visible ? '隐藏图例项' : '显示图例项'}
                aria-pressed={entry.visible}
                data-testid={`legend-visible-${entry.colorId}`}
                onClick={() => store.toggleLegendVisible(entry.colorId)}
              >
                {entry.visible ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className={styles.miniBtn}
                title="上移一位"
                aria-label="上移图例"
                disabled={index === 0}
                data-testid={`legend-up-${entry.colorId}`}
                onClick={() => store.moveLegendAt(index, -1)}
              >
                <ArrowUp size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={styles.miniBtn}
                title="下移一位"
                aria-label="下移图例"
                disabled={index === entries.length - 1}
                data-testid={`legend-down-${entry.colorId}`}
                onClick={() => store.moveLegendAt(index, 1)}
              >
                <ArrowDown size={13} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      <div className={styles.markLegendTitle}>标记图例（圆点）</div>
      <p className="hint">
        只输出导出范围内实际放置、已填写说明且开启显示的标记颜色；顺序与上方颜色一致，数量随“显示数量”开关显示。留空不输出；整体关闭“显示图例”时颜色图例与标记图例都不输出。
      </p>
      <div className={styles.legendList} data-testid="mark-legend-list">
        {entries.map((entry) => {
          const color = doc.palette.find((c) => c.id === entry.colorId);
          if (!color) return null;
          const usage = markUsedCounts.get(entry.colorId) ?? 0;
          const name = PRESET_NAMES[entry.colorId];
          const display = name ? `${name} ${color.hex}` : color.hex;
          const rowClass = `${styles.legendRow} ${entry.markVisible ? '' : styles.legendHidden}`;
          return (
            <div key={entry.colorId} className={rowClass} data-testid={`mark-legend-row-${entry.colorId}`}>
              <span
                className={`${styles.legendSwatch} ${styles.markSwatch}`}
                style={{ background: color.hex }}
                title={display}
                aria-hidden="true"
              />
              <input
                type="text"
                className={`input ${styles.legendInput}`}
                aria-label={`${display} 的标记图例说明`}
                placeholder="标记说明（留空不输出）"
                value={entry.markLabel}
                maxLength={500}
                data-testid={`mark-legend-label-${entry.colorId}`}
                onChange={(e) => store.updateMarkLegendLabel(entry.colorId, e.target.value)}
              />
              <span className={styles.legendUsage} title="导出范围内的标记数量">
                {usage > 0 ? `${usage} 个` : '未使用'}
              </span>
              <button
                type="button"
                className={styles.miniBtn}
                title={entry.markVisible ? '点击隐藏此标记图例项' : '点击显示此标记图例项'}
                aria-label={entry.markVisible ? '隐藏标记图例项' : '显示标记图例项'}
                aria-pressed={entry.markVisible}
                data-testid={`mark-legend-visible-${entry.colorId}`}
                onClick={() => store.toggleMarkLegendVisible(entry.colorId)}
              >
                {entry.markVisible ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
