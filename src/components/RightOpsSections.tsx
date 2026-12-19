import { useEffect, useState } from 'react';
import { Check, Palette, Plus } from 'lucide-react';
import { PRESET_NAMES, contrastTextColor, normalizeHex } from '../core/colors';
import { computeBounds, countColorInRange, usedColorIds } from '../core/doc';
import { validateExtend, type ExtendDeltas } from '../core/operations';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './Editor.module.css';

function displayName(id: string, hex: string): string {
  return PRESET_NAMES[id] ? `${PRESET_NAMES[id]} ${hex}` : hex;
}

export function PaletteSection(): JSX.Element {
  const doc = useEditor((s) => s.doc);
  const colorId = useEditor((s) => s.colorId);
  const [open, setOpen] = useState(false);
  const [hexText, setHexText] = useState('#42B883');
  const [error, setError] = useState<string | null>(null);

  const selected = doc.palette.find((c) => c.id === colorId) ?? doc.palette[0];
  const wellValue = normalizeHex(hexText) ?? '#42B883';

  useEffect(() => {
    setError(null);
  }, [colorId, doc]);

  const handleAdd = (): void => {
    const res = store.addCustomColor(hexText);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError(null);
    const normalized = normalizeHex(hexText) ?? hexText;
    if (res.added) store.toast('success', `已添加自定义颜色 ${normalized}`);
    else store.toast('info', `颜色 ${normalized} 已存在，已选中`);
    setHexText(normalized);
    setOpen(false);
  };

  return (
    <section className={styles.section} aria-label="调色盘">
      <h2 className={styles.sectionTitle}>
        <Palette size={14} aria-hidden="true" />
        调色盘
        <span className={styles.badge}>{doc.palette.length} 色</span>
      </h2>
      <div className={styles.swatchGrid} role="group" aria-label="颜色列表">
        {doc.palette.map((c) => {
          const active = c.id === colorId;
          const name = PRESET_NAMES[c.id] ?? '';
          const label = name ? `${name} ${c.hex}` : c.hex;
          return (
            <button
              key={c.id}
              type="button"
              className={`${styles.swatch} ${active ? styles.swatchActive : ''}`}
              style={{ background: c.hex }}
              aria-label={label}
              aria-pressed={active}
              title={label}
              data-testid={`swatch-${c.id}`}
              data-selected={active ? 'true' : undefined}
              onClick={() => store.setColor(c.id)}
            >
              {active && <Check size={15} color={contrastTextColor(c.hex)} strokeWidth={3} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {selected && (
        <div className={styles.swatchName} data-testid="selected-color">
          当前：{displayName(selected.id, selected.hex)}
        </div>
      )}
      <button
        type="button"
        className="btn btnSm btnSoft"
        data-testid="add-color-toggle"
        aria-expanded={open}
        title="添加自定义颜色（六位 HEX，同值复用）"
        onClick={() => {
          setOpen((v) => !v);
          setError(null);
        }}
      >
        <Plus size={14} aria-hidden="true" />
        {open ? '收起自定义颜色' : '自定义颜色'}
      </button>
      {open && (
        <div className={styles.customForm}>
          <div className={styles.customRow}>
            <input
              type="color"
              className={styles.colorWell}
              aria-label="取色器"
              value={wellValue}
              onChange={(e) => {
                setHexText(e.target.value.toUpperCase());
                setError(null);
              }}
            />
            <input
              type="text"
              className={`input ${error ? 'inputError' : ''}`}
              aria-label="六位 HEX 颜色"
              placeholder="#42B883"
              maxLength={7}
              value={hexText}
              data-testid="custom-hex-input"
              onChange={(e) => {
                setHexText(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
            />
          </div>
          {error && (
            <div className="errorText" role="alert" data-testid="custom-color-error">
              {error}
            </div>
          )}
          <button type="button" className="btn btnPrimary btnSm" data-testid="custom-add" onClick={handleAdd}>
            添加并使用
          </button>
        </div>
      )}
    </section>
  );
}

function parseNonNeg(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

export function ExtendSection(): JSX.Element {
  const doc = useEditor((s) => s.doc);
  const rev = useEditor((s) => s.docRevision);
  void rev;
  const [top, setTop] = useState('0');
  const [bottom, setBottom] = useState('0');
  const [left, setLeft] = useState('0');
  const [right, setRight] = useState('0');

  const tv = parseNonNeg(top);
  const bv = parseNonNeg(bottom);
  const lv = parseNonNeg(left);
  const rv = parseNonNeg(right);
  const valid = tv !== null && bv !== null && lv !== null && rv !== null;
  const deltas: ExtendDeltas | null = valid ? { top: tv, right: rv, bottom: bv, left: lv } : null;
  const check = deltas ? validateExtend(doc, deltas) : null;
  const preview = check && check.ok ? check.preview : null;
  const message = !valid ? '请输入非负整数' : check && !check.ok ? check.error : null;

  const submit = (): void => {
    if (!deltas) return;
    const res = store.extendCanvas(deltas);
    if (res.ok) {
      store.toast('success', `已扩展为 ${res.newWidth} × ${res.newHeight}`);
      setTop('0');
      setBottom('0');
      setLeft('0');
      setRight('0');
    } else {
      store.toast('error', res.error);
    }
  };

  const fields: Array<{ label: string; value: string; set: (v: string) => void; testid: string }> = [
    { label: '上', value: top, set: setTop, testid: 'extend-top' },
    { label: '下', value: bottom, set: setBottom, testid: 'extend-bottom' },
    { label: '左', value: left, set: setLeft, testid: 'extend-left' },
    { label: '右', value: right, set: setRight, testid: 'extend-right' },
  ];

  return (
    <section className={styles.section} aria-label="扩展图纸">
      <h2 className={styles.sectionTitle}>扩展图纸</h2>
      <div className={styles.rangeRow}>
        {fields.map((f) => (
          <label key={f.testid} className={styles.rangeField}>
            {f.label}（格）
            <input
              className="input"
              inputMode="numeric"
              value={f.value}
              data-testid={f.testid}
              onChange={(e) => f.set(e.target.value)}
            />
          </label>
        ))}
      </div>
      <div className={styles.swapInfo} data-testid="extend-preview">
        {preview
          ? `新尺寸：${preview.newWidth} × ${preview.newHeight}（原图右移 ${lv}、下移 ${tv}）`
          : message ?? '请输入各方向扩展量'}
      </div>
      <button
        type="button"
        className="btn btnSoft btnSm"
        data-testid="extend-confirm"
        disabled={!preview}
        title="确认扩展：新增空白区域，原图整体右移左增量、下移上增量"
        onClick={submit}
      >
        确认扩展
      </button>
      <p className="hint">
        仅固定图纸支持扩展，只允许扩大、不能缩小或拉伸。扩展后选区和自定义导出范围同步移动，可按历史顺序撤销。
      </p>
    </section>
  );
}

export function ReplaceSection(): JSX.Element {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const rev = useEditor((s) => s.docRevision);
  void rev;
  const usedIds = usedColorIds(doc);
  const usedKey = usedIds.join('|');
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [scope, setScope] = useState<'selection' | 'whole'>('selection');

  useEffect(() => {
    if (!sourceId || !usedIds.includes(sourceId)) {
      setSourceId(usedIds[0] ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usedKey, sourceId]);

  useEffect(() => {
    if (!targetId || !doc.palette.some((c) => c.id === targetId)) {
      const alt = doc.palette.find((c) => c.id !== sourceId) ?? doc.palette[0];
      if (alt) setTargetId(alt.id);
    }
  }, [doc.palette, sourceId, targetId]);

  const effectiveScope: 'selection' | 'whole' = selection ? scope : 'whole';
  const range =
    effectiveScope === 'selection'
      ? selection
      : doc.mode === 'fixed'
        ? { x: 0, y: 0, width: doc.width, height: doc.height }
        : computeBounds(doc);
  const count = sourceId && range ? countColorInRange(doc, sourceId, range) : 0;
  const sameColor = !!sourceId && sourceId === targetId;
  const canExec = !!sourceId && !!targetId && !sameColor && count > 0;

  const handleReplace = (): void => {
    const res = store.replaceColor(sourceId, targetId, effectiveScope);
    if (res.ok) store.toast('success', `已替换 ${res.count} 个格子`);
    else store.toast('error', res.error);
  };

  const labelFor = (id: string): string => {
    const c = doc.palette.find((p) => p.id === id);
    if (!c) return id;
    return PRESET_NAMES[c.id] ? `${PRESET_NAMES[c.id]} ${c.hex}` : c.hex;
  };

  const scopeLabel =
    effectiveScope === 'selection' && selection
      ? `选区内 ${selection.width} × ${selection.height}`
      : '全图';

  return (
    <section className={styles.section} aria-label="颜色替换">
      <h2 className={styles.sectionTitle}>颜色替换</h2>
      {usedIds.length === 0 ? (
        <p className="hint">当前图纸没有有色格，暂无可用源色。</p>
      ) : (
        <>
          <label className={styles.rangeField}>
            源色（范围内已有颜色）
            <select
              className="select"
              data-testid="replace-source"
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            >
              {usedIds.map((id) => (
                <option key={id} value={id}>
                  {labelFor(id)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.rangeField}>
            目标色（调色盘）
            <select
              className="select"
              data-testid="replace-target"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            >
              {doc.palette.map((c) => (
                <option key={c.id} value={c.id}>
                  {labelFor(c.id)}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.radioRow} role="radiogroup" aria-label="替换范围">
            <label className={styles.radioLabel}>
              <input
                type="radio"
                name="replace-scope"
                data-testid="replace-scope-selection"
                disabled={!selection}
                checked={effectiveScope === 'selection'}
                onChange={() => setScope('selection')}
              />
              仅选区内
            </label>
            <label className={styles.radioLabel}>
              <input
                type="radio"
                name="replace-scope"
                data-testid="replace-scope-whole"
                checked={effectiveScope === 'whole'}
                onChange={() => setScope('whole')}
              />
              全图
            </label>
          </div>
          <div className={styles.swapInfo} data-testid="replace-info">
            {sameColor ? '源色与目标色相同，无法替换。' : `范围：${scopeLabel} · 预计替换 ${count} 格`}
          </div>
          <button
            type="button"
            className="btn btnSoft btnSm"
            data-testid="replace-confirm"
            disabled={!canExec}
            title="确认执行颜色替换（可一次撤销）"
            onClick={handleReplace}
          >
            执行替换
          </button>
          <p className="hint">
            只改变选中格子的颜色，不会修改选区外的说明；若源色在全图消失且目标色没有说明，会自动复制源色说明给目标色，撤销时若说明未被手动修改则一并还原。
          </p>
        </>
      )}
    </section>
  );
}
