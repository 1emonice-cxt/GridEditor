import { describe, expect, it } from 'vitest';
import { parseProjectFile, ProjectFileError, serializeProject } from './projectFile';

const BASE_V1 = {
  format: 'grid-design',
  version: 1,
  canvas: { mode: 'fixed', width: 6, height: 4 },
  palette: [
    { id: 'g', hex: '#579F58' },
    { id: 'r', hex: '#E34D59' },
  ],
  cells: [[0, 0, 'g']],
  legend: [{ colorId: 'g', label: '草地', visible: true }],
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

function makeV3(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = JSON.parse(JSON.stringify(BASE_V1)) as Record<string, unknown>;
  return {
    ...base,
    version: 3,
    marks: [
      [2, 1, 'r'],
      [0, 0, 'g'],
    ],
    export: {
      ...(base.export as Record<string, unknown>),
      layout: 'vertical',
      scale: 3,
    },
    ...overrides,
  };
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error('预期抛出 ProjectFileError');
  } catch (err) {
    expect(err).toBeInstanceOf(ProjectFileError);
    expect((err as ProjectFileError).code).toBe(code);
  }
}

describe('工程文件 v3：标记与导出版式/清晰度', () => {
  it('旧版 v1/v2 缺少 marks 与版式字段时按空标记 + 新默认（横向、2×）读取，写出 v3 往返稳定', () => {
    const doc = parseProjectFile(JSON.stringify(BASE_V1));
    expect(doc.marks.size).toBe(0);
    expect(doc.export.layout).toBe('horizontal');
    expect(doc.export.scale).toBe(2);
    const text = serializeProject(doc);
    const obj = JSON.parse(text) as { version: number; marks: unknown[]; export: Record<string, unknown> };
    expect(obj.version).toBe(3);
    expect(obj.marks).toEqual([]);
    expect(obj.export.layout).toBe('horizontal');
    expect(obj.export.scale).toBe(2);
    expect(serializeProject(parseProjectFile(text))).toBe(text);
  });

  it('v3 持久化标记（排序稳定）与导出版式/清晰度，重开后一致', () => {
    const doc = parseProjectFile(JSON.stringify(makeV3()));
    expect(doc.marks.size).toBe(2);
    expect(doc.marks.get('0,0')).toBe('g');
    expect(doc.marks.get('2,1')).toBe('r');
    expect(doc.export.layout).toBe('vertical');
    expect(doc.export.scale).toBe(3);
    const text = serializeProject(doc);
    const obj = JSON.parse(text) as { marks: unknown[] };
    expect(obj.marks).toEqual([
      [0, 0, 'g'],
      [2, 1, 'r'],
    ]);
    const again = parseProjectFile(text);
    expect(again.marks.get('2,1')).toBe('r');
    expect(again.export.layout).toBe('vertical');
    expect(again.export.scale).toBe(3);
    expect(serializeProject(again)).toBe(text);
  });

  it('固定图纸顶点 (W,H) 合法；越界、无效颜色、重复坐标与未来版本被拒绝', () => {
    const ok = parseProjectFile(JSON.stringify(makeV3({ marks: [[6, 4, 'g']] })));
    expect(ok.marks.get('6,4')).toBe('g');

    expectCode(() => parseProjectFile(JSON.stringify(makeV3({ marks: [[7, 0, 'g']] }))), 'out-of-bounds');
    expectCode(() => parseProjectFile(JSON.stringify(makeV3({ marks: [[0, 5, 'g']] }))), 'out-of-bounds');
    expectCode(() => parseProjectFile(JSON.stringify(makeV3({ marks: [[-1, 0, 'g']] }))), 'out-of-bounds');
    expectCode(
      () =>
        parseProjectFile(
          JSON.stringify(
            makeV3({
              marks: [
                [1, 1, 'g'],
                [1, 1, 'r'],
              ],
            }),
          ),
        ),
      'invalid-structure',
    );
    expectCode(() => parseProjectFile(JSON.stringify(makeV3({ marks: [[1, 1, 'zzz']] }))), 'invalid-color');
    expectCode(() => parseProjectFile(JSON.stringify(makeV3({ version: 4 }))), 'unsupported-version');
    expectCode(
      () =>
        parseProjectFile(
          JSON.stringify({
            ...makeV3(),
            export: { ...(makeV3().export as Record<string, unknown>), scale: 4 },
          }),
        ),
      'invalid-structure',
    );
  });

  it('图例条目保留标记图例说明与显示开关；旧文件缺省为空说明、显示', () => {
    const v3 = makeV3();
    const legend = v3.legend as Array<Record<string, unknown>>;
    legend[0].markLabel = '宝箱位置';
    legend[0].markVisible = false;
    const doc = parseProjectFile(JSON.stringify(v3));
    expect(doc.legend[0]).toMatchObject({
      colorId: 'g',
      label: '草地',
      markLabel: '宝箱位置',
      markVisible: false,
    });
    const text = serializeProject(doc);
    const obj = JSON.parse(text) as { legend: Array<Record<string, unknown>> };
    expect(obj.legend[0]).toMatchObject({ markLabel: '宝箱位置', markVisible: false });
    expect(obj.legend[1]).toMatchObject({ markLabel: '', markVisible: true });
    expect(serializeProject(parseProjectFile(text))).toBe(text);

    // 旧 v1/v2 文件 legend 无标记图例字段：按空说明、显示补齐
    const legacy = parseProjectFile(JSON.stringify(BASE_V1));
    expect(legacy.legend.every((l) => l.markLabel === '' && l.markVisible)).toBe(true);
  });

  it('无限图纸允许负顶点坐标', () => {
    const doc = parseProjectFile(
      JSON.stringify(
        makeV3({
          canvas: { mode: 'infinite' },
          cells: [],
          marks: [
            [-3, -2, 'g'],
            [5, 1, 'r'],
          ],
          export: {
            ...(makeV3().export as Record<string, unknown>),
            area: { mode: 'bounds' },
          },
        }),
      ),
    );
    expect(doc.marks.get('-3,-2')).toBe('g');
    expect(doc.marks.get('5,1')).toBe('r');
  });
});
