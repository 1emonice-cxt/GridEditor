import { useEffect, useRef, useState } from 'react';
import { Check, Type } from 'lucide-react';
import { drawAreaAnnotationText } from '../core/annotationDraw';
import { layoutAreaText } from '../core/annotationText';
import { areaBackgroundHexes, areaConflict, type BackgroundContext } from '../core/annotations';
import { contrastTextColor, normalizeHex } from '../core/colors';
import { createCanvasMeasurer } from '../core/exportDraw';
import type { TextMeasurer } from '../core/exportLayout';
import type { PaletteColor, TextColorMode } from '../core/types';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './AnnotateSection.module.css';

interface ColorControlProps {
  mode: TextColorMode;
  customColor: string;
  palette: PaletteColor[];
  onMode: (mode: TextColorMode) => void;
  onCustom: (hex: string) => void;
}

function AnnotationColorControl({
  mode,
  customColor,
  palette,
  onMode,
  onCustom,
}: ColorControlProps): JSX.Element {
  const [hexText, setHexText] = useState(customColor);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHexText(customColor);
    setError(null);
  }, [customColor, mode]);

  return (
    <>
      <div className={styles.colorButtons} role="group" aria-label="字体颜色模式">
        <button
          type="button"
          className={`${styles.modeBtn} ${mode === 'auto' ? styles.modeActive : ''}`}
          aria-pressed={mode === 'auto'}
          data-testid="annotation-color-auto"
          title="自动根据底色选择对比度更高的黑色或白色"
          onClick={() => onMode('auto')}
        >
          自动对比色
        </button>
        <button
          type="button"
          className={`${styles.modeBtn} ${mode === 'custom' ? styles.modeActive : ''}`}
          aria-pressed={mode === 'custom'}
          data-testid="annotation-color-custom"
          title="从色块调色盘选择或手动输入 HEX 颜色，不随底色变化"
          onClick={() => onMode('custom')}
        >
          手动颜色
        </button>
      </div>
      {mode === 'auto' ? (
        <p className="hint">根据所在格/区域的实际底色自动选择黑色或白色；多色背景或对比度不足时自动添加轻微描边。</p>
      ) : (
        <>
          <div className={styles.fontSwatchGrid} role="group" aria-label="字体颜色色块调色盘">
            {palette.map((c) => {
              const active = customColor.toUpperCase() === c.hex.toUpperCase();
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`${styles.fontSwatch} ${active ? styles.fontSwatchActive : ''}`}
                  style={{ background: c.hex }}
                  aria-label={`字体颜色 ${c.hex}`}
                  aria-pressed={active}
                  title={c.hex}
                  data-testid={`annotation-swatch-${c.id}`}
                  onClick={() => {
                    setHexText(c.hex);
                    setError(null);
                    onCustom(c.hex);
                  }}
                >
                  {active && (
                    <Check size={13} color={contrastTextColor(c.hex)} strokeWidth={3} aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
          <div className={styles.colorRow}>
            <input
              type="color"
              className={styles.colorWell}
              aria-label="字体颜色取色器"
              data-testid="annotation-color-picker"
              value={normalizeHex(hexText) ?? '#111111'}
              onChange={(e) => {
                const hex = e.target.value.toUpperCase();
                setHexText(hex);
                setError(null);
                onCustom(hex);
              }}
            />
            <input
              type="text"
              className={`input ${error ? 'inputError' : ''}`}
              aria-label="字体颜色 HEX"
              data-testid="annotation-color-hex"
              placeholder="#FFFFFF"
              maxLength={7}
              value={hexText}
              onChange={(e) => {
                const raw = e.target.value;
                setHexText(raw);
                const hex = normalizeHex(raw);
                if (hex) {
                  setError(null);
                  onCustom(hex);
                } else {
                  setError('请输入六位 HEX 颜色，例如 #FFFFFF');
                }
              }}
            />
          </div>
          {error && (
            <div className="errorText" role="alert" data-testid="annotation-color-error">
              {error}
            </div>
          )}
          <p className="hint">点击上方色块快速选色，或使用取色器 / 输入六位 HEX；手动色不随底色变化。</p>
        </>
      )}
    </>
  );
}

export default function AnnotateSection(): JSX.Element {
  const annotateMode = useEditor((s) => s.annotateMode);
  const stampInput = useEditor((s) => s.stampInput);
  const stampChar = useEditor((s) => s.stampChar);
  const stampError = useEditor((s) => s.stampError);
  const globalColorMode = useEditor((s) => s.annotationColorMode);
  const globalCustomColor = useEditor((s) => s.annotationCustomColor);
  const draft = useEditor((s) => s.areaDraft);
  const doc = useEditor((s) => s.doc);
  const rev = useEditor((s) => s.docRevision);
  const selection = useEditor((s) => s.selection);
  void rev;

  const measurerRef = useRef<TextMeasurer | null>(null);
  if (!measurerRef.current) measurerRef.current = createCanvasMeasurer();
  const measurer = measurerRef.current;

  const [composing, setComposing] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);

  const colorMode = draft ? draft.colorMode : globalColorMode;
  const customColor = draft ? draft.customColor : globalCustomColor;
  const conflict = draft ? areaConflict(doc, draft.rect, draft.id) : null;
  const layout =
    draft && draft.text.trim() !== ''
      ? layoutAreaText(draft.text, draft.rect.width, draft.rect.height, measurer)
      : null;
  const overflowMessage = layout && !layout.ok ? layout.message : null;
  const colorInvalid = !!draft && draft.colorMode === 'custom' && !normalizeHex(draft.customColor);
  const canConfirm =
    !!draft && draft.text.trim() !== '' && !overflowMessage && !conflict && !colorInvalid;

  // 区域草稿实时预览：与正式绘制共用排版算法
  useEffect(() => {
    if (!draft) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    const W = 252;
    const H = 132;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#F7FAF8';
    ctx.fillRect(0, 0, W, H);
    const pad = 10;
    const unit = Math.min((W - pad * 2) / draft.rect.width, (H - pad * 2) / draft.rect.height);
    const aw = draft.rect.width * unit;
    const ah = draft.rect.height * unit;
    const ax = (W - aw) / 2;
    const ay = (H - ah) / 2;
    const bgCtx: BackgroundContext = { mode: 'editor' };
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax, ay, aw, ah);
    ctx.clip();
    for (let gy = draft.rect.y; gy < draft.rect.y + draft.rect.height; gy += 1) {
      const py = ay + (gy - draft.rect.y) * unit;
      for (let gx = draft.rect.x; gx < draft.rect.x + draft.rect.width; gx += 1) {
        const px = ax + (gx - draft.rect.x) * unit;
        const cid = doc.cells.get(`${gx},${gy}`);
        ctx.fillStyle = cid ? doc.palette.find((c) => c.id === cid)?.hex ?? '#FFFFFF' : '#FFFFFF';
        ctx.fillRect(px - 0.5, py - 0.5, unit + 1, unit + 1);
      }
    }
    ctx.strokeStyle = 'rgba(211, 222, 217, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < draft.rect.width; i += 1) {
      const x = ax + i * unit;
      ctx.moveTo(x, ay);
      ctx.lineTo(x, ay + ah);
    }
    for (let i = 1; i < draft.rect.height; i += 1) {
      const y = ay + i * unit;
      ctx.moveTo(ax, y);
      ctx.lineTo(ax + aw, y);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#D3DED9';
    ctx.lineWidth = 1;
    ctx.strokeRect(ax + 0.5, ay + 0.5, aw - 1, ah - 1);
    if (draft.text.trim() !== '') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ax, ay, aw, ah);
      ctx.clip();
      drawAreaAnnotationText(ctx, {
        x: ax,
        y: ay,
        width: aw,
        height: ah,
        cellUnitPx: unit,
        areaWidthCells: draft.rect.width,
        areaHeightCells: draft.rect.height,
        text: draft.text,
        style: { colorMode: draft.colorMode, customColor: draft.customColor },
        backgrounds: areaBackgroundHexes(doc, draft.rect, bgCtx),
        measurer,
      });
      ctx.restore();
    }
  }, [draft, doc, rev, measurer]);

  const handleColorMode = (mode: TextColorMode): void => {
    if (draft) store.updateAreaDraft({ colorMode: mode });
    else store.setAnnotationColorStyle(mode);
  };
  const handleCustomColor = (hex: string): void => {
    if (draft) store.updateAreaDraft({ customColor: hex, colorMode: 'custom' });
    else store.setAnnotationColorStyle('custom', hex);
  };
  const handleConfirm = (): void => {
    const res = store.confirmAreaDraft(measurer);
    if (!res.ok) setDraftError(res.error);
    else setDraftError(null);
  };
  const handleCancel = (): void => {
    setDraftError(null);
    store.cancelAreaDraft();
  };
  const previewColor = colorMode === 'custom' ? normalizeHex(customColor) ?? '#111111' : '#111111';

  return (
    <section className={styles.section} aria-label="标注工具">
      <h2 className={styles.title}>
        标注工具
        <Type size={14} aria-hidden="true" />
      </h2>
      <p className={styles.mainHint}>左键标注 · 右键单击删除标注 · 右键拖动画布</p>
      <div className={styles.modeRow} role="group" aria-label="标注模式">
        <button
          type="button"
          className={`${styles.modeBtn} ${annotateMode === 'cell' ? styles.modeActive : ''}`}
          aria-pressed={annotateMode === 'cell'}
          disabled={!!draft}
          data-testid="annotate-mode-cell"
          onClick={() => store.setAnnotateMode('cell')}
        >
          单格标注
        </button>
        <button
          type="button"
          className={`${styles.modeBtn} ${annotateMode === 'area' ? styles.modeActive : ''}`}
          aria-pressed={annotateMode === 'area'}
          disabled={!!draft}
          data-testid="annotate-mode-area"
          onClick={() => store.setAnnotateMode('area')}
        >
          区域文字
        </button>
      </div>

      {annotateMode === 'cell' && !draft && (
        <div className={styles.subGroup}>
          <label className="field">
            标注字符（1 个可见字符）
            <input
              type="text"
              className={`input ${!composing && stampError ? 'inputError' : ''}`}
              data-testid="stamp-input"
              value={stampInput}
              placeholder="★"
              onChange={(e) => store.setStampInput(e.target.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(e) => {
                setComposing(false);
                store.setStampInput(e.currentTarget.value);
              }}
            />
          </label>
          {!composing && stampError && (
            <div className="errorText" role="alert" data-testid="stamp-error">
              {stampError}
            </div>
          )}
          <div className={styles.stampRow}>
            <div
              className={styles.stampPreview}
              data-testid="stamp-preview"
              style={{ color: previewColor }}
              aria-hidden="true"
            >
              {stampChar ?? '—'}
            </div>
            <p className="hint">
              默认 ★，留空时自动使用 ★；支持中文、日文、字母、数字与符号。左键单击或按住拖动连续盖印（始终 1×1，不继承笔刷尺寸），空白与有色格均可并保留底色。
            </p>
          </div>
        </div>
      )}

      {annotateMode === 'area' && !draft && (
        <div className={styles.subGroup}>
          <p className="hint">
            在画布上左键拖出矩形（支持反向、吸附网格、包含两端，固定图纸限制在图内），然后在此输入文字；也可直接使用已有矩形选区。
          </p>
          <button
            type="button"
            className="btn btnSoft btnSm"
            data-testid="use-selection-area"
            disabled={!selection}
            onClick={() => {
              const res = store.beginAreaDraftFromSelection();
              if (!res.ok) store.toast('info', res.error);
            }}
          >
            使用当前选区创建标注
          </button>
          <p className="hint">
            双击已有区域标注可编辑文字与颜色；右键单击区域任意格可删除整条区域标注。任何两个区域不得共享格子；新区域不可覆盖单格或区域标注。
          </p>
        </div>
      )}

      {draft && (
        <div className={styles.subGroup}>
          <div className={styles.draftTitle} data-testid="area-draft-title">
            {draft.id ? '编辑区域标注' : '新建区域标注'} · {draft.rect.width} × {draft.rect.height} 格（列{' '}
            {draft.rect.x + 1}，行 {draft.rect.y + 1}）
          </div>
          <label className="field">
            区域文字（支持多行）
            <textarea
              className="textarea"
              data-testid="area-text-input"
              value={draft.text}
              maxLength={5000}
              rows={3}
              placeholder="输入文字（Enter 换行，Esc 取消）"
              autoFocus
              onChange={(e) => {
                setDraftError(null);
                store.updateAreaDraft({ text: e.target.value });
              }}
            />
          </label>
          {conflict && (
            <div className="errorText" role="alert" data-testid="area-conflict">
              {conflict.kind === 'area'
                ? '与已有区域标注重叠，无法提交：请取消后调整选区'
                : `覆盖了单格标注 (${conflict.x}, ${conflict.y})，无法提交：请取消后调整选区`}
            </div>
          )}
          {overflowMessage && draft.text.trim() !== '' && (
            <div className="errorText" role="alert" data-testid="area-overflow">
              {overflowMessage}
            </div>
          )}
          {draftError && (
            <div className="errorText" role="alert" data-testid="area-error">
              {draftError}
            </div>
          )}
          <div className={styles.previewWrap}>
            <canvas ref={previewRef} data-testid="area-preview-canvas" aria-label="区域文字实时预览" />
          </div>
          <p className="hint">
            每行水平居中、整段垂直居中并自动适配字号；最小可读字号仍放不下时会提示，不会截断。Enter 换行 · Esc 取消。
          </p>
          <div className={styles.btnRow}>
            <button
              type="button"
              className="btn btnPrimary btnSm"
              data-testid="area-confirm"
              disabled={!canConfirm}
              onClick={handleConfirm}
            >
              确认标注
            </button>
            <button type="button" className="btn btnSm" data-testid="area-cancel" onClick={handleCancel}>
              取消
            </button>
          </div>
        </div>
      )}

      <div className={styles.subGroup}>
        <div className={styles.colorTitle}>字体颜色（与笔刷颜色独立）</div>
        <AnnotationColorControl
          mode={colorMode}
          customColor={customColor}
          palette={doc.palette}
          onMode={handleColorMode}
          onCustom={handleCustomColor}
        />
      </div>
      <p className="hint">
        右键单击删除标注仅在标注工具、未拖动时生效（可撤销/重做）；右键拖动始终平移画布。字体色会随底色自动重算，手动色保持不变。
      </p>
    </section>
  );
}
