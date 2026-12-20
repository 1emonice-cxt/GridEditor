import { describe, expect, it } from 'vitest';
import {
  areaBackgroundHexes,
  cellBackgroundHex,
  resolveAnnotationColor,
} from './annotations';
import {
  layoutAreaText,
  layoutAreaTextFallback,
  layoutSingleGlyph,
} from './annotationText';
import { createDoc, setCell } from './doc';
import type { TextMeasurer } from './exportLayout';

const measurer: TextMeasurer = {
  measure: (text, font) => {
    const m = /(\d+)px/.exec(font);
    const size = m ? Number(m[1]) : 20;
    return text.length * size * 0.6;
  },
};

describe('区域文字自适应排版', () => {
  it('短文本在单格内以最大字号单行居中适配', () => {
    const res = layoutAreaText('★', 1, 1, measurer);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.layout.lines).toEqual(['★']);
      expect(res.layout.fontSize).toBeGreaterThan(24);
    }
  });

  it('多行文本与手动换行：保留行结构并自动缩小字号', () => {
    const res = layoutAreaText('第一行\n第二行\n第三行', 2, 2, measurer);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.layout.lines).toEqual(['第一行', '第二行', '第三行']);
      expect(res.layout.fontSize).toBeLessThan(72);
    }
  });

  it('超长连续字符按宽度自动换行，不溢出；行宽不超过可用宽度', () => {
    const long = 'A'.repeat(40);
    const res = layoutAreaText(long, 2, 2, measurer);
    expect(res.ok).toBe(true);
    if (res.ok) {
      const innerW = 2 * 100 - 24;
      expect(res.layout.lines.length).toBeGreaterThan(1);
      for (const line of res.layout.lines) {
        expect(measurer.measure(line, `600 ${res.layout.fontSize}px x`)).toBeLessThanOrEqual(innerW + 0.01);
      }
      expect(res.layout.lines.join('')).toBe(long);
    }
  });

  it('纯空白拒绝；最小可读字号仍放不下时返回 too-long 而非截断', () => {
    const empty = layoutAreaText('   \n  ', 2, 2, measurer);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe('empty');
    const tiny = layoutAreaText('A'.repeat(300), 1, 1, measurer);
    expect(tiny.ok).toBe(false);
    if (!tiny.ok) {
      expect(tiny.code).toBe('too-long');
      expect(tiny.message).toContain('减少文字或扩大选区');
    }
    const fallback = layoutAreaTextFallback('A'.repeat(300), 1, measurer);
    expect(fallback.fontSize).toBe(24);
    expect(fallback.lines.length).toBeGreaterThan(1);
  });

  it('单格字符自适应字号不超过单格 78%，复杂字素按宽度收缩', () => {
    const star = layoutSingleGlyph('★', measurer);
    expect(star.fontSize).toBeLessThanOrEqual(78);
    const wide: TextMeasurer = { measure: () => 200 };
    const shrunk = layoutSingleGlyph('M', wide);
    expect(shrunk.fontSize).toBeLessThan(star.fontSize);
  });
});

describe('字体颜色解析与背景', () => {
  it('自动对比色：浅底选黑、深底选白；多色背景启用轻微描边；手动色固定', () => {
    expect(resolveAnnotationColor({ colorMode: 'auto', customColor: null }, ['#FFFFFF']).color).toBe('#111111');
    expect(resolveAnnotationColor({ colorMode: 'auto', customColor: null }, ['#252932']).color).toBe('#FFFFFF');
    const mixed = resolveAnnotationColor({ colorMode: 'auto', customColor: null }, ['#FFFFFF', '#252932']);
    expect(mixed.needsHalo).toBe(true);
    const custom = resolveAnnotationColor({ colorMode: 'custom', customColor: '#abcdef' }, ['#FFFFFF']);
    expect(custom.color).toBe('#ABCDEF');
    expect(custom.needsHalo).toBe(false);
  });

  it('空白格背景上下文：编辑器白色；导出按空白格/整体背景/透明处理', () => {
    const doc = createDoc('fixed', 3, 3);
    setCell(doc, 0, 0, 'red');
    expect(cellBackgroundHex(doc, 1, 1, { mode: 'editor' })).toBe('#FFFFFF');
    expect(cellBackgroundHex(doc, 0, 0, { mode: 'editor' })).toBe('#E34D59');
    expect(cellBackgroundHex(doc, 1, 1, { mode: 'export', showBlank: false, background: '#FAFAF2' })).toBe('#FAFAF2');
    expect(cellBackgroundHex(doc, 1, 1, { mode: 'export', showBlank: false, background: 'transparent' })).toBe('#FFFFFF');
    expect(cellBackgroundHex(doc, 1, 1, { mode: 'export', showBlank: true, background: '#FAFAF2' })).toBe('#FFFFFF');
  });

  it('区域背景集合包含区域内有色格与空白背景，不包含区域外颜色', () => {
    const doc = createDoc('fixed', 4, 2);
    setCell(doc, 0, 0, 'red');
    setCell(doc, 3, 1, 'blue');
    const bgs = areaBackgroundHexes(doc, { x: 0, y: 0, width: 1, height: 1 }, { mode: 'editor' });
    expect(bgs).toEqual(['#E34D59']);
    const mixed = areaBackgroundHexes(doc, { x: 0, y: 0, width: 2, height: 1 }, { mode: 'editor' });
    expect(mixed).toContain('#E34D59');
    expect(mixed).toContain('#FFFFFF');
    expect(mixed).not.toContain('#3875BE');
  });
});
