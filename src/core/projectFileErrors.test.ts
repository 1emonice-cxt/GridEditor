import { describe, expect, it } from 'vitest';
import { parseProjectFile, ProjectFileError } from './projectFile';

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
    title: '',
    description: '',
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

describe('工程文件校验细节', () => {
  it('拒绝重复坐标、重复色值、重复图例与未知字段', () => {
    const dupCell = clone(EXAMPLE) as Record<string, unknown>;
    dupCell.cells = [
      [0, 0, 'g'],
      [0, 0, 'w'],
    ];
    expectCode(() => parseProjectFile(JSON.stringify(dupCell)), 'invalid-structure');

    const dupHex = clone(EXAMPLE) as Record<string, unknown>;
    (dupHex.palette as Array<Record<string, string>>)[1].hex = '#579F58';
    expectCode(() => parseProjectFile(JSON.stringify(dupHex)), 'invalid-structure');

    const dupId = clone(EXAMPLE) as Record<string, unknown>;
    (dupId.palette as Array<Record<string, string>>)[1].id = 'g';
    expectCode(() => parseProjectFile(JSON.stringify(dupId)), 'invalid-structure');

    const dupLegend = clone(EXAMPLE) as Record<string, unknown>;
    dupLegend.legend = [
      { colorId: 'g', label: 'a', visible: true },
      { colorId: 'g', label: 'b', visible: true },
    ];
    expectCode(() => parseProjectFile(JSON.stringify(dupLegend)), 'invalid-structure');

    const unknownField = clone(EXAMPLE) as Record<string, unknown>;
    unknownField.extra = 1;
    expectCode(() => parseProjectFile(JSON.stringify(unknownField)), 'invalid-structure');
  });

  it('校验导出设置语义：圆角、自定义范围、背景与尺寸', () => {
    const bigRadius = clone(EXAMPLE) as Record<string, unknown>;
    (bigRadius.export as Record<string, unknown>).radius = 10;
    expectCode(() => parseProjectFile(JSON.stringify(bigRadius)), 'invalid-structure');

    const areaOut = clone(EXAMPLE) as Record<string, unknown>;
    (areaOut.export as Record<string, unknown>).area = { mode: 'custom', x: 2, y: 0, width: 2, height: 1 };
    expectCode(() => parseProjectFile(JSON.stringify(areaOut)), 'out-of-bounds');

    const badBg = clone(EXAMPLE) as Record<string, unknown>;
    (badBg.export as Record<string, unknown>).background = 'red';
    expectCode(() => parseProjectFile(JSON.stringify(badBg)), 'invalid-structure');

    const transparent = clone(EXAMPLE) as Record<string, unknown>;
    (transparent.export as Record<string, unknown>).background = 'transparent';
    const doc = parseProjectFile(JSON.stringify(transparent));
    expect(doc.export.background).toBe('transparent');

    const zeroWidth = clone(EXAMPLE) as Record<string, unknown>;
    (zeroWidth.canvas as Record<string, unknown>).width = 0;
    expectCode(() => parseProjectFile(JSON.stringify(zeroWidth)), 'invalid-structure');

    const badCellSize = clone(EXAMPLE) as Record<string, unknown>;
    (badCellSize.export as Record<string, unknown>).cellSize = 0;
    expectCode(() => parseProjectFile(JSON.stringify(badCellSize)), 'invalid-structure');
  });

  it('无限图纸带 width 字段会被拒绝；合法自定义范围在固定图内通过', () => {
    const raw = clone(EXAMPLE) as Record<string, unknown>;
    raw.canvas = { mode: 'infinite', width: 3 };
    (raw.export as Record<string, unknown>).area = { mode: 'bounds' };
    expectCode(() => parseProjectFile(JSON.stringify(raw)), 'invalid-structure');

    const custom = clone(EXAMPLE) as Record<string, unknown>;
    (custom.export as Record<string, unknown>).area = { mode: 'custom', x: 1, y: 0, width: 2, height: 2 };
    const doc = parseProjectFile(JSON.stringify(custom));
    expect(doc.export.area).toEqual({ mode: 'custom', x: 1, y: 0, width: 2, height: 2 });
  });

  it('超过 32 MiB 先被大小检查拒绝', () => {
    expectCode(() => parseProjectFile('{}', 32 * 1024 * 1024 + 1), 'too-large');
  });
});
