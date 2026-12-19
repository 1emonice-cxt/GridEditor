import { describe, expect, it } from 'vitest';
import { normalizeHex, makeColorId, findColorByHex, contrastTextColor } from './colors';
import { createDoc, getCell, setCell } from './doc';
import {
  brushCells,
  clampRectToDoc,
  linePoints,
  normalizeRect,
  inDocBounds,
} from './geometry';
import { applyCommand, History, makeEntry } from './history';
import { StrokeSession } from './operations';

describe('颜色工具', () => {
  it('规范化 HEX 输入并拒绝非法值', () => {
    expect(normalizeHex(' e34d59 ')).toBe('#E34D59');
    expect(normalizeHex('#42b883')).toBe('#42B883');
    expect(normalizeHex('12345')).toBeNull();
    expect(normalizeHex('#GGGGGG')).toBeNull();
    expect(normalizeHex('')).toBeNull();
  });

  it('同值复用且新颜色生成唯一 ID', () => {
    const doc = createDoc('fixed', 5, 5);
    expect(findColorByHex(doc.palette, '#579f58')?.id).toBe('green-dark');
    const id = makeColorId(doc.palette, '#42B883');
    expect(id).toBe('custom-42b883');
    doc.palette.push({ id, hex: '#42B883' });
    expect(makeColorId(doc.palette, '#42B883')).toBe('custom-42b883-2');
  });

  it('对比文字色在深色上为白、浅色上为深', () => {
    expect(contrastTextColor('#252932')).toBe('#FFFFFF');
    expect(contrastTextColor('#FFFFFF')).toBe('#243B35');
  });
});

describe('坐标与笔刷', () => {
  it('1×1 / 2×2 / 3×3 覆盖范围', () => {
    expect(brushCells(5, 5, 1)).toEqual([[5, 5]]);
    expect(brushCells(5, 5, 2)).toEqual([
      [5, 5],
      [6, 5],
      [5, 6],
      [6, 6],
    ]);
    const b3 = brushCells(5, 5, 3);
    expect(b3).toHaveLength(9);
    expect(b3).toContainEqual([4, 4]);
    expect(b3).toContainEqual([6, 6]);
  });

  it('Bresenham 路径连续无断点', () => {
    const pts = linePoints(0, 0, 6, 3);
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([6, 3]);
    for (let i = 1; i < pts.length; i += 1) {
      const dx = Math.abs(pts[i][0] - pts[i - 1][0]);
      const dy = Math.abs(pts[i][1] - pts[i - 1][1]);
      expect(Math.max(dx, dy)).toBe(1);
    }
    expect(linePoints(2, 2, -3, -1)[0]).toEqual([2, 2]);
  });

  it('矩形规范化支持反向拖动，空矩形裁剪返回 null', () => {
    expect(normalizeRect(5, 4, 2, 1)).toEqual({ x: 2, y: 1, width: 4, height: 4 });
    const doc = createDoc('fixed', 10, 10);
    expect(clampRectToDoc(doc, { x: 8, y: 8, width: 5, height: 5 })).toEqual({
      x: 8,
      y: 8,
      width: 2,
      height: 2,
    });
    expect(clampRectToDoc(doc, { x: 20, y: 20, width: 3, height: 3 })).toBeNull();
    const inf = createDoc('infinite');
    expect(clampRectToDoc(inf, { x: -50, y: -50, width: 3, height: 3 })).toEqual({
      x: -50,
      y: -50,
      width: 3,
      height: 3,
    });
    expect(inDocBounds(inf, -999, 500)).toBe(true);
    expect(inDocBounds(doc, 10, 0)).toBe(false);
  });
});

describe('笔画（一次按下至释放为一笔）', () => {
  it('2×2 点击右下角仅填 1 格；3×3 点击左上角填 4 格', () => {
    const doc = createDoc('fixed', 5, 5);
    const s2 = new StrokeSession(doc, 2, 'red');
    s2.strokeTo(4, 4);
    const c2 = s2.finish();
    expect(c2 && c2.type === 'cells' ? c2.changes : []).toHaveLength(1);
    expect(getCell(doc, 4, 4)).toBe('red');

    const doc3 = createDoc('fixed', 5, 5);
    const s3 = new StrokeSession(doc3, 3, 'blue');
    s3.strokeTo(0, 0);
    const cmd = s3.finish();
    expect(cmd && cmd.type === 'cells' ? cmd.changes.length : 0).toBe(4);
    expect(getCell(doc3, 0, 0)).toBe('blue');
    expect(getCell(doc3, 1, 1)).toBe('blue');
    expect(getCell(doc3, 2, 2)).toBeNull();
  });

  it('快速拖动画线无断点，重复经过保留最初旧值，可整体撤销', () => {
    const doc = createDoc('fixed', 20, 20);
    const stroke = new StrokeSession(doc, 1, 'green-dark');
    stroke.strokeTo(1, 1);
    stroke.strokeTo(10, 1);
    stroke.strokeTo(1, 1);
    const cmd = stroke.finish();
    const changes = cmd && cmd.type === 'cells' ? cmd.changes : [];
    expect(changes).toHaveLength(10);
    expect(changes.every((c) => c.before === null && c.after === 'green-dark')).toBe(true);
    const history = new History();
    history.push(makeEntry('绘制', cmd!));
    history.undo(doc);
    expect(doc.cells.size).toBe(0);
    history.redo(doc);
    expect(doc.cells.size).toBe(10);
    expect(getCell(doc, 5, 1)).toBe('green-dark');
  });

  it('固定边界裁剪且不向内挪动', () => {
    const doc = createDoc('fixed', 4, 4);
    const s = new StrokeSession(doc, 3, 'red');
    s.strokeTo(3, 0);
    s.finish();
    expect(getCell(doc, 3, 0)).toBe('red');
    expect(doc.cells.size).toBe(4);
    const s2 = new StrokeSession(doc, 2, 'blue');
    s2.strokeTo(3, 3);
    s2.finish();
    expect(doc.cells.size).toBe(5);
    expect(getCell(doc, 3, 3)).toBe('blue');
  });

  it('橡皮擦白格不产生历史；橡皮擦除有色格恢复空白', () => {
    const doc = createDoc('fixed', 3, 3);
    setCell(doc, 1, 1, 'red');
    const blank = new StrokeSession(doc, 1, null);
    blank.strokeTo(0, 0);
    expect(blank.finish()).toBeNull();
    const erase = new StrokeSession(doc, 1, null);
    erase.strokeTo(1, 1);
    const cmd = erase.finish();
    expect(getCell(doc, 1, 1)).toBeNull();
    expect(cmd && cmd.type === 'cells' ? cmd.changes[0] : null).toEqual({
      x: 1,
      y: 1,
      before: 'red',
      after: null,
    });
  });

  it('已结束的笔画不再接受续画', () => {
    const doc = createDoc('fixed', 3, 3);
    const s = new StrokeSession(doc, 1, 'red');
    s.strokeTo(0, 0);
    s.finish();
    s.strokeTo(2, 2);
    expect(getCell(doc, 2, 2)).toBeNull();
  });

  it('applyCommand 的 cells 命令可撤销/重做', () => {
    const doc = createDoc('fixed', 3, 3);
    const s = new StrokeSession(doc, 1, 'red');
    s.strokeTo(1, 1);
    const cmd = s.finish()!;
    const h = new History();
    h.push(makeEntry('绘制', cmd));
    h.undo(doc);
    expect(getCell(doc, 1, 1)).toBeNull();
    h.redo(doc);
    expect(getCell(doc, 1, 1)).toBe('red');
    applyCommand(doc, cmd, 'undo');
    expect(doc.cells.size).toBe(0);
  });
});
