import { describe, expect, it } from 'vitest';
import {
  contentSignature,
  parseProjectFile,
  ProjectFileError,
  serializeProject,
} from './projectFile';

const EXAMPLE = {
  format: 'grid-design',
  version: 1,
  canvas: { mode: 'fixed', width: 3, height: 2 },
  palette: [
    { id: 'g', hex: '#579F58' },
    { id: 'w', hex: '#FFFFFF' },
  ],
  cells: [
    [0, 0, 'g'],
    [2, 1, 'w'],
  ],
  legend: [
    { colorId: 'g', label: '草地', visible: true },
    { colorId: 'w', label: '白石', visible: true },
  ],
  export: {
    title: '示例布局',
    description: '两种材料',
    signature: '',
    area: { mode: 'full' },
    cellSize: 18,
    gap: 3,
    radius: 4,
    showBorder: true,
    showBlank: true,
    background: '#FAFAF2',
    showLegend: true,
    showCounts: false,
  },
};

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error('预期抛出 ProjectFileError');
  } catch (err) {
    expect(err).toBeInstanceOf(ProjectFileError);
    expect((err as ProjectFileError).code).toBe(code);
  }
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe('工程文件解析与序列化', () => {
  it('解析规格书示例：1 绿 1 白 4 空，字段完整', () => {
    const doc = parseProjectFile(JSON.stringify(EXAMPLE));
    expect(doc.mode).toBe('fixed');
    expect(doc.width).toBe(3);
    expect(doc.height).toBe(2);
    expect(doc.cells.size).toBe(2);
    expect(doc.cells.get('0,0')).toBe('g');
    expect(doc.cells.get('2,1')).toBe('w');
    expect(doc.legend.map((l) => [l.colorId, l.label, l.visible])).toEqual([
      ['g', '草地', true],
      ['w', '白石', true],
    ]);
    expect(doc.export.title).toBe('示例布局');
    expect(doc.export.area).toEqual({ mode: 'full' });
    expect(doc.export.cellSize).toBe(18);
    expect(doc.export.background).toBe('#FAFAF2');
  });

  it('序列化后再次解析逐项一致，cells 排序稳定', () => {
    const doc = parseProjectFile(JSON.stringify(EXAMPLE));
    const text = serializeProject(doc);
    expect(contentSignature(doc)).toBe(text);
    const again = parseProjectFile(text);
    expect(serializeProject(again)).toBe(text);
    const parsed = JSON.parse(text) as { cells: unknown[] };
    expect(parsed.cells).toEqual([
      [0, 0, 'g'],
      [2, 1, 'w'],
    ]);
  });

  it('小写 HEX 规范化为大写；缺失图例自动补齐', () => {
    const raw = clone(EXAMPLE) as Record<string, unknown>;
    (raw.palette as Array<Record<string, string>>)[0].hex = '#579f58';
    raw.legend = [{ colorId: 'g', label: '草地', visible: true }];
    (raw.export as Record<string, unknown>).background = '#fafaf2';
    const doc = parseProjectFile(JSON.stringify(raw));
    expect(doc.palette[0].hex).toBe('#579F58');
    expect(doc.export.background).toBe('#FAFAF2');
    expect(doc.legend).toHaveLength(2);
    expect(doc.legend[1]).toEqual({
      colorId: 'w',
      label: '',
      visible: true,
      markLabel: '',
      markVisible: true,
    });
  });

  it('无限模式允许负坐标并拒绝 full 导出范围', () => {
    const raw = clone(EXAMPLE) as Record<string, unknown>;
    raw.canvas = { mode: 'infinite' };
    raw.cells = [
      [-3, -2, 'g'],
      [5, 1, 'w'],
    ];
    (raw.export as Record<string, unknown>).area = { mode: 'bounds' };
    const doc = parseProjectFile(JSON.stringify(raw));
    expect(doc.mode).toBe('infinite');
    expect(doc.width).toBe(0);
    expect(doc.cells.get('-3,-2')).toBe('g');
    const bad = clone(raw) as Record<string, unknown>;
    (bad.export as Record<string, unknown>).area = { mode: 'full' };
    expectCode(() => parseProjectFile(JSON.stringify(bad)), 'invalid-structure');
  });

  it('区分损坏、版本不支持、坐标越界与颜色引用无效', () => {
    expectCode(() => parseProjectFile('{oops'), 'invalid-json');
    expectCode(() => parseProjectFile('[]'), 'invalid-structure');
    const wrongFormat = clone(EXAMPLE) as Record<string, unknown>;
    wrongFormat.format = 'other';
    expectCode(() => parseProjectFile(JSON.stringify(wrongFormat)), 'invalid-structure');
    const future = clone(EXAMPLE) as Record<string, unknown>;
    future.version = 4;
    expectCode(() => parseProjectFile(JSON.stringify(future)), 'unsupported-version');

    const outOfBounds = clone(EXAMPLE) as Record<string, unknown>;
    outOfBounds.cells = [[3, 0, 'g']];
    expectCode(() => parseProjectFile(JSON.stringify(outOfBounds)), 'out-of-bounds');
    const negativeFixed = clone(EXAMPLE) as Record<string, unknown>;
    negativeFixed.cells = [[-1, 0, 'g']];
    expectCode(() => parseProjectFile(JSON.stringify(negativeFixed)), 'out-of-bounds');

    const badCellColor = clone(EXAMPLE) as Record<string, unknown>;
    badCellColor.cells = [[0, 0, 'zzz']];
    expectCode(() => parseProjectFile(JSON.stringify(badCellColor)), 'invalid-color');
    const badLegendColor = clone(EXAMPLE) as Record<string, unknown>;
    (badLegendColor.legend as Array<Record<string, unknown>>)[0].colorId = 'zzz';
    expectCode(() => parseProjectFile(JSON.stringify(badLegendColor)), 'invalid-color');
  });
});
