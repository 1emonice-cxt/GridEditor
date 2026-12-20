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
    { colorId: 'g', label: '草地', visible: true, markLabel: '', markVisible: true },
    { colorId: 'w', label: '白石', visible: true, markLabel: '', markVisible: true },
    { colorId: 'unused', label: '未使用色', visible: true, markLabel: '', markVisible: true },
  ];
  doc.cells = new Map([
    ['0,0', 'g'],
    ['2,1', 'w'],
  ]);
  return doc;
}

function settings(overrides: Partial<ExportSettings> = {}): ExportSettings {
  // 既有布局断言基于旧版纵向排版与 1× 清晰度
  return { ...defaultExportSettings('full'), layout: 'vertical', scale: 1, ...overrides };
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
    if (!res.ok) expect(res.message).toContain('没有可导出的内容');

    const inf = createDoc('infinite');
    const full = resolveExportRange(inf, settings({ area: { mode: 'full' } }));
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.message).toContain('无限图纸');
  });
});

describe('横向版式（图左文右）与清晰度倍率', () => {
  it('默认版式为横向、清晰度 2×', () => {
    const s = defaultExportSettings('full');
    expect(s.layout).toBe('horizontal');
    expect(s.scale).toBe(2);
  });

  it('无右侧文字内容时只输出网格：宽度随网格收紧，不保留 320 最小内容宽', () => {
    const doc = createDoc('fixed', 4, 3);
    const res = layoutExport(doc, { ...defaultExportSettings('full'), scale: 1 }, measurer);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.scene.grid.x).toBe(M.paddingX);
    expect(res.scene.grid.y).toBe(M.paddingY);
    expect(res.scene.width).toBe(4 * 18 + 3 * 3 + M.paddingX * 2);
    expect(res.scene.height).toBe(3 * 18 + 2 * 3 + M.paddingY * 2);
    expect(res.scene.blocks).toHaveLength(0);
    expect(res.scene.legend).toBeNull();
  });

  it('标题/注释/图例/署名位于网格右侧并左对齐；署名在右侧内容不超高时对齐网格底边', () => {
    const doc = makeDoc();
    const res = layoutExport(
      doc,
      settings({
        layout: 'horizontal',
        scale: 1,
        cellSize: 90,
        gap: 0,
        showLegend: false,
        title: '标题',
        description: '注释文字',
        signature: '— 署名 —',
      }),
      measurer,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const scene = res.scene;
    const gridW = 3 * 90;
    const gridH = 2 * 90;
    const sideX = M.paddingX + gridW + M.gridGap;
    // 标题 2×42×0.6=50.4→51；注释 4×20×0.6=48；署名 6×22×0.6=79.2→80
    const sideWidth = 80;
    expect(scene.grid.x).toBe(M.paddingX);
    expect(scene.grid.y).toBe(M.paddingY);
    expect(scene.width).toBe(M.paddingX * 2 + gridW + M.gridGap + sideWidth);
    expect(scene.height).toBe(M.paddingY * 2 + gridH);
    expect(scene.blocks.map((b) => b.kind)).toEqual(['title', 'description', 'signature']);
    for (const b of scene.blocks) {
      expect(b.align).toBe('left');
      for (const line of b.lines) expect(line.x).toBe(sideX);
    }
    // 署名对齐网格底边：paddingY + gridH - signatureLineHeight
    const sig = scene.blocks[2];
    expect(sig.lines[0].y).toBe(M.paddingY + gridH - M.signatureLineHeight);
    expect(sig.lines[0].y).toBeGreaterThan(scene.blocks[1].lines[0].y + M.descLineHeight);
  });

  it('图例位于右列且数量右对齐；与网格间距一致', () => {
    const doc = makeDoc();
    const res = layoutExport(
      doc,
      settings({ layout: 'horizontal', scale: 1, showCounts: true, title: '', description: '', signature: '' }),
      measurer,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const gridW = 3 * 18 + 2 * 3;
    const sideX = M.paddingX + gridW + M.gridGap;
    const legend = res.scene.legend;
    expect(legend).not.toBeNull();
    if (!legend) return;
    expect(legend.x).toBe(sideX);
    expect(legend.rows[0].swatch.x).toBe(sideX);
    expect(legend.rows[0].count?.text).toBe('× 1');
    const count = legend.rows[0].count;
    if (count) expect(count.x).toBeGreaterThan(legend.rows[0].labelLines[0].x);
    expect(res.scene.width).toBeGreaterThan(sideX);
  });

  it('清晰度倍率计入像素上限；超限提示缩小清晰度', () => {
    const doc = createDoc('fixed', 100, 100);
    const huge = layoutExport(doc, { ...defaultExportSettings('full'), scale: 2 }, measurer);
    expect(huge.ok).toBe(false);
    if (!huge.ok) {
      expect(huge.code).toBe('too-large');
      expect(huge.message).toContain('清晰度 2×');
    }
    const standard = layoutExport(doc, { ...defaultExportSettings('full'), scale: 1 }, measurer);
    expect(standard.ok).toBe(true);
    if (standard.ok) {
      expect(standard.scene.width).toBe(100 * 18 + 99 * 3 + M.paddingX * 2);
      expect(standard.scene.height).toBe(100 * 18 + 99 * 3 + M.paddingY * 2);
    }
  });
});

describe('标记图例布局', () => {
  it('标记图例（横向）：圆点色块、说明与数量；隐藏/空说明/范围外颜色不输出；关闭图例整体不输出', () => {
    const doc = makeDoc();
    doc.legend[0].markLabel = '采集点';
    doc.legend[1].markLabel = '障碍';
    doc.legend[1].markVisible = false;
    doc.legend[2].markLabel = '未使用的标记说明';
    doc.marks.set('0,0', 'g');
    doc.marks.set('1,0', 'g');
    doc.marks.set('3,2', 'w');
    const res = layoutExport(
      doc,
      settings({
        layout: 'horizontal',
        scale: 1,
        showCounts: true,
        title: '',
        description: '',
        signature: '',
      }),
      measurer,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const scene = res.scene;
    const gridW = 3 * 18 + 2 * 3;
    const sideX = M.paddingX + gridW + M.gridGap;
    expect(scene.legend?.rows).toHaveLength(2);
    expect(scene.markLegend).not.toBeNull();
    const ml = scene.markLegend;
    if (!ml) return;
    expect(ml.x).toBe(sideX);
    expect(ml.rows).toHaveLength(1);
    expect(ml.rows[0].circle).toBe(true);
    expect(ml.rows[0].swatch.hex).toBe('#579F58');
    expect(ml.rows[0].labelLines[0].text).toBe('采集点');
    expect(ml.rows[0].labelLines[0].x).toBe(sideX + M.swatchSize + M.swatchGap);
    expect(ml.rows[0].count?.text).toBe('× 2');
    // 颜色图例 2 行高 66，再间隔 markLegendGap 后开始标记图例
    expect(ml.y).toBe(M.paddingY + 2 * M.legendLineHeight + M.legendRowGap + M.markLegendGap);

    // 关闭数量：无 count 文本
    const noCounts = layoutExport(
      doc,
      settings({ layout: 'horizontal', scale: 1, showCounts: false, title: '', description: '', signature: '' }),
      measurer,
    );
    if (noCounts.ok) expect(noCounts.scene.markLegend?.rows[0].count).toBeNull();

    // 关闭整体图例：颜色图例与标记图例都不输出
    const noLegend = layoutExport(
      doc,
      settings({ layout: 'horizontal', scale: 1, showLegend: false, title: '', description: '', signature: '' }),
      measurer,
    );
    if (noLegend.ok) {
      expect(noLegend.scene.legend).toBeNull();
      expect(noLegend.scene.markLegend).toBeNull();
    }

    // 自定义范围排除所有已填写说明的标记颜色：标记图例为空（颜色图例与标记图例分别按各自范围内数据过滤）
    const cropped = layoutExport(
      doc,
      settings({
        layout: 'horizontal',
        scale: 1,
        title: '',
        description: '',
        signature: '',
        area: { mode: 'custom', x: 0, y: 1, width: 1, height: 1 },
      }),
      measurer,
    );
    expect(cropped.ok).toBe(true);
    if (cropped.ok) expect(cropped.scene.markLegend).toBeNull();
  });

  it('标记图例（纵向）：位于颜色图例下方并计入内容宽度', () => {
    const doc = makeDoc();
    doc.legend[0].markLabel = '采集点';
    doc.marks.set('0,0', 'g');
    const res = layoutExport(
      doc,
      settings({ layout: 'vertical', scale: 1, title: '', description: '', signature: '', showCounts: true }),
      measurer,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const scene = res.scene;
    expect(scene.legend).not.toBeNull();
    expect(scene.markLegend).not.toBeNull();
    const legend = scene.legend;
    const ml = scene.markLegend;
    if (!legend || !ml) return;
    expect(ml.x).toBe(M.paddingX);
    expect(ml.rows[0].circle).toBe(true);
    expect(ml.rows[0].count?.text).toBe('× 1');
    // 颜色图例 2 行高 66，间隔 markLegendGap 后为标记图例
    expect(ml.y).toBe(legend.y + 2 * M.legendLineHeight + M.legendRowGap + M.markLegendGap);
    expect(scene.height).toBe(M.paddingY * 2 + scene.grid.height + M.legendGap + 66 + M.markLegendGap + 28);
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
