import { describe, expect, it } from 'vitest';
import { createDoc, computeContentBounds, setCell } from './doc';
import { layoutExport, resolveExportRange, type TextMeasurer } from './exportLayout';
import { areaOutlineStyle } from './exportRender';
import type { ExportSettings } from './types';

const measurer: TextMeasurer = {
  measure: (text, font) => {
    const m = /(\d+)px/.exec(font);
    const size = m ? Number(m[1]) : 20;
    return text.length * size * 0.6;
  },
};

const settings = (overrides: Partial<ExportSettings> = {}): ExportSettings => ({
  title: '',
  description: '',
  signature: '',
  area: { mode: 'bounds' },
  cellSize: 18,
  gap: 3,
  radius: 4,
  showBorder: true,
  showBlank: true,
  background: '#FAFAF2',
  showLegend: true,
  showCounts: false,
  layout: 'vertical',
  scale: 1,
  ...overrides,
});

describe('导出区域边界虚线样式', () => {
  it('随导出格边长缩放并限制上下限，衬底始终宽于虚线且虚线段长于间隙', () => {
    const def = areaOutlineStyle(18);
    expect(def.lineWidth).toBeCloseTo(1.98, 5);
    expect(def.haloWidth).toBeGreaterThan(def.lineWidth);
    expect(def.dash).toBeGreaterThan(def.gap);
    expect(def.dash).toBeCloseTo(7.2, 5);
    expect(def.gap).toBeCloseTo(5.04, 5);

    const tiny = areaOutlineStyle(2);
    expect(tiny.lineWidth).toBe(1);
    expect(tiny.haloWidth).toBeGreaterThanOrEqual(2);
    expect(tiny.dash).toBeGreaterThanOrEqual(2.5);
    expect(tiny.gap).toBeGreaterThanOrEqual(1.5);

    const huge = areaOutlineStyle(2048);
    expect(huge.lineWidth).toBe(4);
    expect(huge.haloWidth).toBeLessThanOrEqual(6.5);
    expect(huge.dash).toBeLessThanOrEqual(12);
    expect(huge.gap).toBeLessThanOrEqual(8);
  });
});

describe('导出范围并集与纯文字图纸布局', () => {
  it('外接矩形并集包含有色格、单格标注与完整区域矩形（支持负坐标与纯文字）', () => {
    const doc = createDoc('infinite');
    doc.cellTexts.set('-2,-3', { text: '★', colorMode: 'auto', customColor: null });
    doc.areas.push({
      id: 'area-1',
      x: 2,
      y: 3,
      width: 2,
      height: 1,
      text: '区域',
      colorMode: 'auto',
      customColor: null,
    });
    expect(computeContentBounds(doc)).toEqual({ x: -2, y: -3, width: 6, height: 7 });
    const range = resolveExportRange(doc, settings());
    expect(range).toEqual({ ok: true, range: { x: -2, y: -3, width: 6, height: 7 } });
    const lay = layoutExport(doc, settings(), measurer);
    expect(lay.ok).toBe(true);
    if (lay.ok) {
      expect(lay.scene.grid.cols).toBe(6);
      expect(lay.scene.grid.rows).toBe(7);
    }
  });

  it('纯文字图纸关闭空白格/透明背景仍可布局，且字体色不进入图例统计', () => {
    const doc = createDoc('fixed', 5, 4);
    setCell(doc, 1, 1, 'red');
    doc.cellTexts.set('2,1', { text: '★', colorMode: 'custom', customColor: '#00FF00' });
    doc.areas.push({
      id: 'area-1',
      x: 0,
      y: 2,
      width: 3,
      height: 2,
      text: '纯文字',
      colorMode: 'auto',
      customColor: null,
    });
    doc.legend[0].label = '红色';
    const lay = layoutExport(
      doc,
      settings({ showBlank: false, background: 'transparent', showCounts: true }),
      measurer,
    );
    expect(lay.ok).toBe(true);
    if (lay.ok) {
      expect(lay.scene.usedCounts.get('red')).toBe(1);
      expect(lay.scene.legend?.rows).toHaveLength(1);
      expect(lay.scene.grid.showBlank).toBe(false);
      expect(lay.scene.background).toBe('transparent');
    }
  });

  it('自定义导出范围只裁切布局；区域文字过长时阻止导出并提示', () => {
    const doc = createDoc('fixed', 6, 4);
    doc.areas.push({
      id: 'area-1',
      x: 1,
      y: 1,
      width: 3,
      height: 2,
      text: '居中的区域文字',
      colorMode: 'auto',
      customColor: null,
    });
    const cropped = layoutExport(
      doc,
      settings({ area: { mode: 'custom', x: 1, y: 1, width: 1, height: 1 } }),
      measurer,
    );
    expect(cropped.ok).toBe(true);
    if (cropped.ok) expect(cropped.scene.range).toEqual({ x: 1, y: 1, width: 1, height: 1 });

    const longDoc = createDoc('fixed', 4, 4);
    longDoc.areas.push({
      id: 'area-long',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      text: 'A'.repeat(300),
      colorMode: 'auto',
      customColor: null,
    });
    const lay = layoutExport(longDoc, settings({ area: { mode: 'full' } }), measurer);
    expect(lay.ok).toBe(false);
    if (!lay.ok) {
      expect(lay.code).toBe('annotation');
      expect(lay.message).toContain('减少文字或扩大选区');
    }
  });
});
