import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Download } from 'lucide-react';
import { computeContentBounds, countColorsInRange, countMarkColorsInRange } from '../core/doc';
import { createCanvasMeasurer, drawSceneToCanvas, exportSceneToPngBlob } from '../core/exportDraw';
import { layoutExport, resolveExportRange, type TextMeasurer } from '../core/exportLayout';
import type { ExportArea, ExportLayout, ExportScale } from '../core/types';
import { triggerDownload } from '../services/fileAdapter';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import { LegendEditor, NumberField } from './ExportFields';
import styles from './ExportPanel.module.css';

function sanitizePngName(input: string, fallback: string): string {
  const base = input.trim().replace(/\.png$/i, '').replace(/[\\/:*?"<>|]/g, '_');
  return `${base || fallback || 'grid-design'}.png`;
}

export default function ExportPanel(): JSX.Element {
  const doc = useEditor((s) => s.doc);
  const projectName = useEditor((s) => s.projectName);
  const selection = useEditor((s) => s.selection);
  const docRevision = useEditor((s) => s.docRevision);
  const exporting = useEditor((s) => s.exporting);

  const measurerRef = useRef<TextMeasurer | null>(null);
  if (!measurerRef.current) measurerRef.current = createCanvasMeasurer();
  const measurer = measurerRef.current;

  // 预览与正式导出共用同一布局结果；先完成布局与像素上限检查，再绘制预览
  const layout = useMemo(
    () => layoutExport(doc, doc.export, measurer),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, doc.export, docRevision, measurer],
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 800, h: 560 });
  const [fileName, setFileName] = useState(`${projectName || '未命名工程'}.png`);
  const [lastBg, setLastBg] = useState(doc.export.background === 'transparent' ? '#FAFAF2' : doc.export.background);

  const settings = doc.export;
  const area = settings.area;

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const update = (): void => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.max(120, Math.floor(r.width)), h: Math.max(120, Math.floor(r.height)) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 无限图纸不存在“完整图纸”范围：若读到非法组合则回退为自动裁剪
  useEffect(() => {
    if (doc.mode === 'infinite' && area.mode === 'full') {
      store.setExportArea({ mode: 'bounds' });
    }
  }, [doc.mode, area.mode]);

  const scene = layout.ok ? layout.scene : null;
  const outScale = settings.scale;
  const outW = scene ? Math.round(scene.width * outScale) : 0;
  const outH = scene ? Math.round(scene.height * outScale) : 0;
  const scale = scene ? Math.min(1, (box.w - 40) / scene.width, (box.h - 40) / scene.height) : 1;

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !scene) return;
    try {
      drawSceneToCanvas(canvas, doc, scene, Math.max(0.005, scale), window.devicePixelRatio || 1);
    } catch {
      /* 预览绘制失败不阻断设置修改与导出 */
    }
  }, [scene, scale, doc, docRevision]);

  const bounds = computeContentBounds(doc);
  const hasCells = bounds !== null;
  const rangeInfo = resolveExportRange(doc, settings);
  const usedCounts = rangeInfo.ok
    ? countColorsInRange(doc, rangeInfo.range)
    : new Map<string, number>();
  const markUsedCounts = rangeInfo.ok
    ? countMarkColorsInRange(doc, rangeInfo.range)
    : new Map<string, number>();

  const handleAreaMode = (mode: ExportArea['mode']): void => {
    if (mode === 'full') {
      store.setExportArea({ mode: 'full' });
    } else if (mode === 'bounds') {
      store.setExportArea({ mode: 'bounds' });
    } else {
      const base =
        selection ??
        bounds ??
        (doc.mode === 'fixed'
          ? { x: 0, y: 0, width: Math.min(1, doc.width), height: Math.min(1, doc.height) }
          : { x: 0, y: 0, width: 1, height: 1 });
      store.setExportArea({ mode: 'custom', x: base.x, y: base.y, width: base.width, height: base.height });
    }
  };

  const handleExport = async (): Promise<void> => {
    if (!layout.ok || exporting) return;
    store.setExporting(true);
    try {
      const blob = await exportSceneToPngBlob(doc, layout.scene, settings.scale);
      const name = sanitizePngName(fileName, projectName);
      triggerDownload(name, blob, 'image/png');
      store.toast('success', `已导出 ${name}（${outW} × ${outH} px）`);
    } catch (err) {
      store.toast('error', err instanceof Error ? err.message : 'PNG 导出失败，请重试');
    } finally {
      store.setExporting(false);
    }
  };

  const isTransparent = settings.background === 'transparent';
  const bgValue = isTransparent ? lastBg : settings.background;
  const rangeText = rangeInfo.ok
    ? `导出范围：x ${rangeInfo.range.x}，y ${rangeInfo.range.y}，${rangeInfo.range.width} × ${rangeInfo.range.height} 格`
    : rangeInfo.message;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="导出 PNG">
      <header className={styles.header}>
        <button type="button" className="btn btnSm" data-testid="export-back" onClick={() => store.closeExportPanel()}>
          <ArrowLeft size={15} aria-hidden="true" />
          返回编辑
        </button>
        <h1 className={styles.headerTitle}>导出 PNG</h1>
        <span className={styles.headerSub}>实时预览 · 预览与成图共用布局，导出不会修改格子</span>
        <span className={styles.headerSpacer} />
        <button
          type="button"
          className="btn btnPrimary btnSm"
          data-testid="export-save-header"
          disabled={!layout.ok || exporting}
          onClick={() => void handleExport()}
        >
          <Download size={15} aria-hidden="true" />
          {exporting ? '正在导出…' : '保存 PNG'}
        </button>
      </header>
      <div className={styles.body}>
        <div className={styles.previewPane}>
          <div className={styles.previewMeta}>
            <span data-testid="export-range-info">{rangeText}</span>
            {scene && <span>预计像素：{outW} × {outH} px</span>}
          </div>
          <div className={styles.previewStage} ref={stageRef}>
            {layout.ok ? (
              <div className={styles.previewFrame}>
                <canvas
                  ref={previewCanvasRef}
                  className={styles.previewCanvas}
                  data-testid="export-preview-canvas"
                  aria-label="导出实时预览"
                />
              </div>
            ) : (
              <div className={styles.previewError} role="alert" data-testid="export-error">
                <AlertTriangle size={18} aria-hidden="true" />
                <span>{layout.message}</span>
              </div>
            )}
          </div>
        </div>

        <aside className={styles.settingsPane} aria-label="导出设置">
          <section className={styles.group} aria-label="文本">
            <h2 className={styles.groupTitle}>文本</h2>
            <label className="field">
              标题
              <input
                className="input"
                data-testid="export-title"
                value={settings.title}
                maxLength={500}
                placeholder="例如：虫场 3.4"
                onChange={(e) => store.updateExport({ title: e.target.value })}
              />
            </label>
            <label className="field">
              注释
              <textarea
                className="textarea"
                data-testid="export-desc"
                value={settings.description}
                maxLength={5000}
                placeholder="多行注释，支持中英文、数字与常用符号，自动换行"
                onChange={(e) => store.updateExport({ description: e.target.value })}
              />
            </label>
            <label className="field">
              署名
              <input
                className="input"
                data-testid="export-signature"
                value={settings.signature}
                maxLength={200}
                placeholder="可留空；仅显示你填写的内容"
                onChange={(e) => store.updateExport({ signature: e.target.value })}
              />
            </label>
            <p className="hint">留空或关闭的区域不占空间；长文本自动换行，不会截断。</p>
          </section>

          <section className={styles.group} aria-label="范围">
            <h2 className={styles.groupTitle}>范围</h2>
            <label className="field">
              导出范围
              <select
                className="select"
                data-testid="export-area-mode"
                value={area.mode === 'full' && doc.mode === 'infinite' ? 'bounds' : area.mode}
                onChange={(e) => handleAreaMode(e.target.value as ExportArea['mode'])}
              >
                {doc.mode === 'fixed' && (
                  <option value="full">
                    完整图纸（{doc.width} × {doc.height}）
                  </option>
                )}
                <option value="bounds" disabled={!hasCells}>
                  内容外接矩形（有色格或标注）{hasCells ? '' : '（当前没有可导出的内容）'}
                </option>
                <option value="custom">自定义范围</option>
              </select>
            </label>
            {!hasCells && (
              <p className="hint" data-testid="export-empty-hint">
                当前图纸没有可导出的内容（有色格或标注）：自动裁剪不可用，请选择明确范围以导出空网格。
              </p>
            )}
            {area.mode === 'custom' && (
              <>
                <div className={styles.rangeInfo} data-testid="export-custom-rect">
                  自定义范围：x {area.x}，y {area.y}，宽 {area.width} × 高 {area.height} 格
                </div>
                <button
                  type="button"
                  className="btn btnSoft btnSm"
                  data-testid="export-pick-area"
                  onClick={() => store.beginPickArea()}
                >
                  在画布上框选范围
                </button>
              </>
            )}
            <p className="hint">
              框选会暂回画布；固定图纸只能框选图内区域，无限图纸默认自动裁剪。隐藏空白不会改变导出边界。
            </p>
          </section>

          <section className={styles.group} aria-label="样式">
            <h2 className={styles.groupTitle}>样式</h2>
            <div className={styles.row2}>
              <label className="field">
                版式
                <select
                  className="select"
                  data-testid="export-layout"
                  value={settings.layout}
                  onChange={(e) => store.updateExport({ layout: e.target.value as ExportLayout })}
                >
                  <option value="horizontal">图左文右（横向）</option>
                  <option value="vertical">上下排列（纵向）</option>
                </select>
              </label>
              <label className="field">
                清晰度
                <select
                  className="select"
                  data-testid="export-scale"
                  value={String(settings.scale)}
                  onChange={(e) => store.updateExport({ scale: Number(e.target.value) as ExportScale })}
                >
                  <option value="1">1×（标准）</option>
                  <option value="2">2×（推荐，更清晰）</option>
                  <option value="3">3×（超高清）</option>
                </select>
              </label>
            </div>
            <div className={styles.row3}>
              <NumberField
                label="格边长 px"
                value={settings.cellSize}
                min={1}
                max={2048}
                testid="export-cell-size"
                onCommit={(n) => store.updateExport({ cellSize: n })}
              />
              <NumberField
                label="间距 px"
                value={settings.gap}
                min={0}
                max={2048}
                testid="export-gap"
                onCommit={(n) => store.updateExport({ gap: n })}
              />
              <NumberField
                label="圆角 px"
                value={settings.radius}
                min={0}
                max={Math.floor(settings.cellSize / 2)}
                testid="export-radius"
                onCommit={(n) => store.updateExport({ radius: n })}
              />
            </div>
            <div className={styles.checkGrid}>
              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  data-testid="export-show-border"
                  checked={settings.showBorder}
                  onChange={(e) => store.updateExport({ showBorder: e.target.checked })}
                />
                显示边框
              </label>
              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  data-testid="export-show-blank"
                  checked={settings.showBlank}
                  onChange={(e) => store.updateExport({ showBlank: e.target.checked })}
                />
                显示空白格
              </label>
            </div>
            <div className={styles.bgRow}>
              <label className="field" style={{ flex: '0 0 auto' }}>
                背景色
                <input
                  type="color"
                  className={styles.bgWell}
                  data-testid="export-bg-color"
                  aria-label="背景色"
                  value={bgValue}
                  disabled={isTransparent}
                  onChange={(e) => {
                    const hex = e.target.value.toUpperCase();
                    setLastBg(hex);
                    store.updateExport({ background: hex });
                  }}
                />
              </label>
              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  data-testid="export-bg-transparent"
                  checked={isTransparent}
                  onChange={(e) => store.updateExport({ background: e.target.checked ? 'transparent' : lastBg })}
                />
                透明背景
              </label>
            </div>
            <p className="hint">
              默认 18 px 格边长、3 px 间距、4 px 圆角、暖白背景。清晰度 2×/3× 会按相同版式以更高像素重新绘制（不是放大位图），文字与线条放大查看更清晰；预计像素已包含清晰度倍率。
            </p>
          </section>

          <LegendEditor doc={doc} usedCounts={usedCounts} markUsedCounts={markUsedCounts} />

          <section className={styles.group} aria-label="输出">
            <h2 className={styles.groupTitle}>输出</h2>
            {layout.ok ? (
              <div className={styles.pixelInfo} data-testid="export-pixel-size">
                预计像素：{outW} × {outH} px
              </div>
            ) : (
              <div className={styles.pixelError} role="alert" data-testid="export-pixel-error">
                {layout.message}
              </div>
            )}
            <label className="field">
              PNG 文件名
              <input
                type="text"
                className="input"
                data-testid="export-filename"
                value={fileName}
                maxLength={120}
                onChange={(e) => setFileName(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btnPrimary"
              data-testid="export-save"
              disabled={!layout.ok || exporting}
              onClick={() => void handleExport()}
            >
              <Download size={16} aria-hidden="true" />
              {exporting ? '正在编码 PNG…' : '保存 PNG'}
            </button>
            <p className="hint">
              单边上限 8192 px、总面积上限 1600 万像素（含清晰度倍率）；超出时会在分配资源前提示缩小范围、格尺寸或清晰度。编码失败不会影响当前编辑。
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
