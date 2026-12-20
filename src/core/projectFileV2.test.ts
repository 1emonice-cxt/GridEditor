import { describe, expect, it } from 'vitest';
import { parseProjectFile, ProjectFileError, serializeProject } from './projectFile';

const BASE_V1 = {
  format: 'grid-design',
  version: 1,
  canvas: { mode: 'fixed', width: 6, height: 4 },
  palette: [{ id: 'g', hex: '#579F58' }],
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

function makeV2(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = JSON.parse(JSON.stringify(BASE_V1)) as Record<string, unknown>;
  return {
    ...base,
    version: 2,
    annotations: {
      cells: [
        { x: 1, y: 1, text: '★', colorMode: 'auto', color: null },
        { x: 2, y: 2, text: '中', colorMode: 'custom', color: '#ff0000' },
      ],
      areas: [
        {
          id: 'area-1',
          x: 3,
          y: 0,
          width: 2,
          height: 2,
          text: '第一行\n第二行',
          colorMode: 'auto',
          color: null,
        },
      ],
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

describe('工程文件 v2 标注往返与 v1 兼容', () => {
  it('v1 旧工程缺少 annotations 时按空集合读取，并写出 v3', () => {
    const doc = parseProjectFile(JSON.stringify(BASE_V1));
    expect(doc.cellTexts.size).toBe(0);
    expect(doc.areas).toHaveLength(0);
    expect(doc.marks.size).toBe(0);
    expect(doc.cells.size).toBe(1);
    const text = serializeProject(doc);
    const obj = JSON.parse(text) as {
      version: number;
      annotations: { cells: unknown[]; areas: unknown[] };
      marks: unknown[];
    };
    expect(obj.version).toBe(3);
    expect(obj.annotations).toEqual({ cells: [], areas: [] });
    expect(obj.marks).toEqual([]);
    const again = parseProjectFile(text);
    expect(serializeProject(again)).toBe(text);
  });

  it('v2 完整持久化单格标注与区域文字并规范化大写 HEX', () => {
    const doc = parseProjectFile(JSON.stringify(makeV2()));
    expect(doc.cellTexts.get('1,1')).toEqual({ text: '★', colorMode: 'auto', customColor: null });
    expect(doc.cellTexts.get('2,2')).toEqual({ text: '中', colorMode: 'custom', customColor: '#FF0000' });
    expect(doc.areas).toHaveLength(1);
    expect(doc.areas[0]).toMatchObject({
      id: 'area-1',
      x: 3,
      y: 0,
      width: 2,
      height: 2,
      text: '第一行\n第二行',
      colorMode: 'auto',
      customColor: null,
    });
    const text = serializeProject(doc);
    expect(parseProjectFile(text).areas[0].text).toBe('第一行\n第二行');
    expect(serializeProject(parseProjectFile(text))).toBe(text);
    const raw = makeV2();
    (raw.annotations as { areas: Array<Record<string, unknown>> }).areas[0].colorMode = 'custom';
    (raw.annotations as { areas: Array<Record<string, unknown>> }).areas[0].color = '#00ff88';
    const doc2 = parseProjectFile(JSON.stringify(raw));
    expect(doc2.areas[0].customColor).toBe('#00FF88');
  });

  it('拒绝损坏的标注：越界、重复、非法文本、缺色、重叠与覆盖单格', () => {
    const outArea = makeV2();
    (outArea.annotations as { areas: Array<Record<string, unknown>> }).areas[0].x = 5;
    expectCode(() => parseProjectFile(JSON.stringify(outArea)), 'out-of-bounds');

    const outCell = makeV2();
    (outCell.annotations as { cells: Array<Record<string, unknown>> }).cells[0].x = 9;
    expectCode(() => parseProjectFile(JSON.stringify(outCell)), 'out-of-bounds');

    const dupCell = makeV2();
    (dupCell.annotations as { cells: Array<Record<string, unknown>> }).cells.push({
      x: 1,
      y: 1,
      text: '●',
      colorMode: 'auto',
      color: null,
    });
    expectCode(() => parseProjectFile(JSON.stringify(dupCell)), 'invalid-structure');

    const badText = makeV2();
    (badText.annotations as { cells: Array<Record<string, unknown>> }).cells[0].text = 'ab';
    expectCode(() => parseProjectFile(JSON.stringify(badText)), 'invalid-structure');

    const noColor = makeV2();
    (noColor.annotations as { cells: Array<Record<string, unknown>> }).cells[1].color = null;
    expectCode(() => parseProjectFile(JSON.stringify(noColor)), 'invalid-structure');

    const overlapAreas = makeV2();
    (overlapAreas.annotations as { areas: Array<Record<string, unknown>> }).areas.push({
      id: 'area-2',
      x: 4,
      y: 1,
      width: 1,
      height: 1,
      text: '重叠',
      colorMode: 'auto',
      color: null,
    });
    expectCode(() => parseProjectFile(JSON.stringify(overlapAreas)), 'invalid-structure');

    const areaOverCell = makeV2();
    (areaOverCell.annotations as { cells: Array<Record<string, unknown>> }).cells[0] = {
      x: 3,
      y: 0,
      text: '★',
      colorMode: 'auto',
      color: null,
    };
    expectCode(() => parseProjectFile(JSON.stringify(areaOverCell)), 'invalid-structure');

    const dupId = makeV2();
    (dupId.annotations as { areas: Array<Record<string, unknown>> }).areas.push({
      id: 'area-1',
      x: 0,
      y: 2,
      width: 1,
      height: 1,
      text: '重复',
      colorMode: 'auto',
      color: null,
    });
    expectCode(() => parseProjectFile(JSON.stringify(dupId)), 'invalid-structure');

    const emptyArea = makeV2();
    (emptyArea.annotations as { areas: Array<Record<string, unknown>> }).areas[0].text = '   ';
    expectCode(() => parseProjectFile(JSON.stringify(emptyArea)), 'invalid-structure');
  });
});
