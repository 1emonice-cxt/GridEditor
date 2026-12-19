import { describe, expect, it } from 'vitest';
import { createDoc, defaultExportSettings, setCell } from './doc';
import {
  EXPORT_METRICS as M,
  gridPixelSize,
  layoutExport,
  resolveExportRange,
  wrapText,
  type TextMeasurer,
} from './exportLayout';
import type { ExportSettings } from './types';

/** 固定字宽测量：字号(px) × 字符数 × 0.6 */
const measurer: TextMeasurer = {
  measure: (text, font) => {
    const m = /(\d+)px/.exec(font);
    const size = m ? Number(m[1]) : 20;
    return text.length * size * 0.6;
  },
};

function makeDoc() {
  const doc = createDoc('fixed', 3, 2);
  doc.palette = [
    { id: 'g', hex: '#579F58' },
    { id: 'w', hex: '#FFFFFF' },
    { id: 'unused', hex: '#123456' },
  ];
  doc.legend = [
    { colorId: 'g', label: '草地', visible: true },
    { colorId: 'w', label: '白石', visible: true },
    { colorId: 'unused', label: '未使用色', visible: true },
  ];
  doc.cells = new Map([
    ['0,0', 'g'],
    ['2,1', 'w'],
  ]);
  return doc;
}

function settings(overrides: Partial<ExportSettings> = {}): ExportSettings {
  return { ...defaultExportSettings('full'), ...overrides };
}

describe('网格尺寸与折行', () => {
  it('网格像素公式：列×格边长 + (列−1)×间距', () => {
    expect(gridPixelSize(40, 40, 18, 3)).toEqual({ width: 837, height: 837 });
    expect(gridPixelSize(1, 1, 18, 3)).toEqual({ width: 18, height: 18 });
    expect(gridPixelSize(10, 5, 1, 0)).toEqual({ width: 10, height: 5 });
  });

  it('中英文、数字与显式换行折行', () => {
    const m: TextMeasurer = { measure: (t) => t.length * 10 };
    expect(wrapText('一二三四五六七', 'f', 50, m)).toEqual(['一二三四五', '六七']);
    expect(wrapText('hello world', 'f', 70, m)).toEqual(['hello', 'world']);
    expect(wrapText('第一行\n第二行', 'f', 1000, m)).toEqual(['第一行', '第二行']);
    expect(wrapText('A'.repeat(25), 'f', 60, m)).toEqual(['AAAAAA', 'AAAAAA', 'AAAAAA', 'AAAAAA', 'A']);
    expect(wrapText('', 'f', 100, m)).toEqual(['']);
  });
});

describe('导出范围解析', () => {
  it('固定图纸支持完整图纸、外接矩形与自定义范围', () => {
    const doc = makeDoc();
    expect(resolveExportRange(doc, settings({ area: { mode: 'full' } }))).toEqual({
      ok: true,
      range: { x: 0, y: 0, width: 3, height: 2 },
    });
    expect(resolveExportRange(doc, settings({ area: { mode: 'bounds' } }))).toEqual({
      ok: true,
      range: { x: 0, y: 0, width: 3, height: 2 },
    });
    expect(
      resolveExportRange(doc, settings({ area: { mode: 'custom', x: 1, y: 1, width: 5, height: 5 } })),
    ).toEqual({ ok: true, range: { x: 1, y: 1, width: 2, height: 1 } });
  });

  it('空图自动裁剪给出引导；无限图拒绝完整图纸', () => {
    const empty = createDoc('fixed', 5, 5);
    const res = resolveExportRange(empty, settings({ area: { mode: 'bounds' } }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toContain('没有有色格');

    const inf = createDoc('infinite');
    const full = resolveExportRange(inf, settings({ area: { mode: 'full' } }));
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.message).toContain('无限图纸');
  });
});

describe('导出布局', () => {
  it('标题、注释、网格、图例、署名自上而下排布且尺寸与公式一致', () => {
    const doc = makeDoc();
    const res = layoutExport(
      doc,
      settings({ title: '示例布局', description: '两种材料', signature: '— 测试 —' }),
      measurer,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const scene = res.scene;
    expect(scene.grid.cols).toBe(3);
    expect(scene.grid.rows).toBe(2);
    expect(scene.grid.width).toBe(3 * 18 + 2 * 3);
    expect(scene.grid.height).toBe(2 * 18 + 1 * 3);
    expect(scene.width).toBe(320 + 2 * M.paddingX);
    expect(scene.blocks.map((b) => b.kind)).toEqual(['title', 'description', 'signature']);
    expect(scene.blocks[0].lines[0].text).toBe('示例布局');
    expect(scene.blocks[0].lines[0].y).toBe(M.paddingY);
    expect(scene.grid.y).toBeGreaterThan(scene.blocks[1].lines[0].y);
    const legendY = scene.legend?.y ?? 0;
    expect(legendY).toBeGreaterThan(scene.grid.y + scene.grid.height);
    expect(scene.blocks[2].lines[0].y).toBeGreaterThan(legendY);
    expect(scene.legend?.rows).toHaveLength(2);
    expect(scene.legend?.rows[0].swatch.hex).toBe('#579F58');
    expect(scene.legend?.rows[1].swatch.hex).toBe('#FFFFFF');
    expect(scene.usedCounts.get('g')).toBe(1);
    expect(scene.usedCounts.get('w')).toBe(1);
    expect(scene.height).toBeGreaterThan(scene.blocks[2].lines[0].y + M.signatureGap);
  });

  it('空白文字与关闭的区域不占空间', () => {
    const doc = makeDoc();
    const minimal = layoutExport(
      doc,
      settings({ title: '  ', description: '', signature: '', showLegend: false }),
      measurer,
    );
    expect(minimal.ok).toBe(true);
    if (minimal.ok) {
      expect(minimal.scene.blocks).toHaveLength(0);
      expect(minimal.scene.legend).toBeNull();
      expect(minimal.scene.grid.y).toBe(M.paddingY);
      expect(minimal.scene.height).toBe(M.paddingY * 2 + minimal.scene.grid.height);
    }
  });

  it('图例过滤：隐藏项、无说明、未使用颜色不输出；整体关闭不占空间', () => {
    const doc = makeDoc();
    doc.legend[0].visible = false;
    const res = layoutExport(doc, settings(), measurer);
    if (!res.ok) throw new Error('应可布局');
    expect(res.scene.legend?.rows).toHaveLength(1);
    expect(res.scene.legend?.rows[0].labelLines[0].text).toBe('白石');

    doc.legend[1].visible = true;
    doc.legend[1].label = '   ';
    const res2 = layoutExport(doc, settings(), measurer);
    if (!res2.ok) throw new Error('应可布局');
    expect(res2.scene.legend).toBeNull();

    const noLegend = layoutExport(makeDoc(), settings({ showLegend: false }), measurer);
    if (!noLegend.ok) throw new Error('应可布局');
    expect(noLegend.scene.legend).toBeNull();
  });

  it('自定义范围在无限图纸保留负坐标位置', () => {
    const inf = createDoc('infinite');
    setCell(inf, -2, -3, 'green-dark');
    const res = layoutExport(
      inf,
      settings({ area: { mode: 'custom', x: -3, y: -4, width: 3, height: 3 } }),
      measurer,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.scene.range).toEqual({ x: -3, y: -4, width: 3, height: 3 });
  });
});
