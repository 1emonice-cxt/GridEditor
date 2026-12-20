import { describe, expect, it } from 'vitest';
import { createDoc, defaultExportSettings, setCell } from './doc';
import { layoutExport, type TextMeasurer } from './exportLayout';
import type { ExportSettings } from './types';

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
  ];
  doc.legend = [
    { colorId: 'g', label: '草地', visible: true, markLabel: '', markVisible: true },
    { colorId: 'w', label: '白石', visible: true, markLabel: '', markVisible: true },
  ];
  doc.cells = new Map([
    ['0,0', 'g'],
    ['2,1', 'w'],
  ]);
  return doc;
}

function settings(overrides: Partial<ExportSettings> = {}): ExportSettings {
  // 既有尺寸断言基于旧版纵向排版与 1× 清晰度
  return { ...defaultExportSettings('full'), layout: 'vertical', scale: 1, ...overrides };
}

describe('导出布局：文本与容量', () => {
  it('长文本自动换行、不截断；数量右对齐', () => {
    const doc = makeDoc();
    const longDesc = '这是一段很长的中文注释，用于验证自动换行与不截断。'.repeat(3);
    const long = layoutExport(
      doc,
      settings({ description: longDesc, title: '标题'.repeat(20), showCounts: true, signature: '小小署名' }),
      measurer,
    );
    expect(long.ok).toBe(true);
    if (!long.ok) return;
    const desc = long.scene.blocks.find((b) => b.kind === 'description');
    const title = long.scene.blocks.find((b) => b.kind === 'title');
    expect(title?.lines.length).toBeGreaterThan(1);
    expect(desc?.lines.length).toBeGreaterThan(1);
    expect(desc?.lines.map((l) => l.text).join('')).toBe(longDesc);
    const row = long.scene.legend?.rows[0];
    expect(row?.count?.text).toBe('× 1');
    if (row?.count) expect(row.count.x).toBeGreaterThan(row.labelLines[0].x);
  });

  it('隐藏空白或关闭边框不改变导出边界与尺寸', () => {
    const doc = makeDoc();
    const a = layoutExport(doc, settings({ showBlank: true, showBorder: true }), measurer);
    const b = layoutExport(doc, settings({ showBlank: false, showBorder: false }), measurer);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.scene.width).toBe(b.scene.width);
    expect(a.scene.height).toBe(b.scene.height);
    expect(b.scene.grid.showBlank).toBe(false);
    expect(b.scene.grid.showBorder).toBe(false);
  });

  it('透明背景设置写入场景', () => {
    const res = layoutExport(makeDoc(), settings({ background: 'transparent' }), measurer);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.scene.background).toBe('transparent');
  });

  it('极远点自动裁剪被提前阻止；框住一个点后可正常导出', () => {
    const inf = createDoc('infinite');
    setCell(inf, -1000000, 0, 'green-dark');
    setCell(inf, 1000000, 0, 'green-dark');
    const huge = layoutExport(inf, settings({ area: { mode: 'bounds' }, cellSize: 18, gap: 3 }), measurer);
    expect(huge.ok).toBe(false);
    if (!huge.ok) {
      expect(huge.code).toBe('too-large');
      expect(huge.message).toContain('超出上限');
    }
    const one = layoutExport(
      inf,
      settings({ area: { mode: 'custom', x: -1000000, y: 0, width: 1, height: 1 } }),
      measurer,
    );
    expect(one.ok).toBe(true);
  });

  it('格边长过大与总面积超限被拒绝', () => {
    const doc = makeDoc();
    const tooBig = layoutExport(doc, settings({ cellSize: 3000, gap: 0 }), measurer);
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.message).toContain('超出上限');

    const wide = createDoc('fixed', 500, 500);
    const areaTooBig = layoutExport(
      wide,
      settings({ area: { mode: 'full' }, cellSize: 30, gap: 0, showLegend: false }),
      measurer,
    );
    expect(areaTooBig.ok).toBe(false);
    if (!areaTooBig.ok) expect(areaTooBig.message).toContain('超出上限');
  });
});
