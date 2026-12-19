import { describe, expect, it } from 'vitest';
import { computeBounds, createDoc, getCell, setCell } from './doc';
import { applyCommand, History, makeEntry } from './history';
import { planExtend, StrokeSession, validateExtend } from './operations';

describe('扩展图纸与撤销', () => {
  it('30×30 上 5 下 5 左 10 → 40×40，原左上格移至第 11 列第 6 行', () => {
    const doc = createDoc('fixed', 30, 30);
    setCell(doc, 0, 0, 'red');
    const sel = { x: 5, y: 5, width: 2, height: 2 };
    doc.export = { ...doc.export, area: { mode: 'custom', x: 1, y: 1, width: 3, height: 3 } };
    const plan = planExtend(doc, sel, { top: 5, bottom: 5, left: 10, right: 0 });
    expect(plan.ok).toBe(true);
    if (!plan.ok || !plan.command || plan.command.type !== 'extend') return;
    const result = applyCommand(doc, plan.command, 'redo');
    expect(doc.width).toBe(40);
    expect(doc.height).toBe(40);
    expect(getCell(doc, 10, 5)).toBe('red');
    expect(getCell(doc, 0, 0)).toBeNull();
    expect(doc.export.area).toEqual({ mode: 'custom', x: 11, y: 6, width: 3, height: 3 });
    expect(result.selection).toEqual({ x: 15, y: 10, width: 2, height: 2 });

    const history = new History();
    history.push(makeEntry('扩展图纸', plan.command));
    const stroke = new StrokeSession(doc, 1, 'blue');
    stroke.strokeTo(0, 0);
    const strokeCmd = stroke.finish();
    if (strokeCmd) history.push(makeEntry('绘制', strokeCmd));
    history.undo(doc);
    expect(getCell(doc, 0, 0)).toBeNull();
    expect(doc.width).toBe(40);
    const undone = history.undo(doc);
    expect(undone?.result.selection).toEqual(sel);
    expect(doc.width).toBe(30);
    expect(doc.height).toBe(30);
    expect(getCell(doc, 0, 0)).toBe('red');
    expect(doc.export.area).toEqual({ mode: 'custom', x: 1, y: 1, width: 3, height: 3 });
    history.redo(doc);
    expect(doc.width).toBe(40);
    expect(getCell(doc, 10, 5)).toBe('red');
  });

  it('拒绝负值、小数、全零、无限模式与超限尺寸', () => {
    const doc = createDoc('fixed', 30, 30);
    expect(validateExtend(doc, { top: -1, bottom: 0, left: 0, right: 0 }).ok).toBe(false);
    expect(validateExtend(doc, { top: 0, bottom: 0, left: 0, right: 0 }).ok).toBe(false);
    expect(validateExtend(doc, { top: 1.5, bottom: 0, left: 0, right: 0 }).ok).toBe(false);
    expect(validateExtend(doc, { top: 0, bottom: 0, left: 100000, right: 0 }).ok).toBe(false);
    const inf = createDoc('infinite');
    expect(planExtend(inf, null, { top: 1, bottom: 0, left: 0, right: 0 }).ok).toBe(false);
  });

  it('右侧与下侧扩展偏移正确', () => {
    const doc = createDoc('fixed', 3, 2);
    setCell(doc, 2, 1, 'green');
    const plan = planExtend(doc, null, { top: 0, bottom: 2, left: 0, right: 1 });
    if (!plan.ok || !plan.command) throw new Error('应可扩展');
    applyCommand(doc, plan.command, 'redo');
    expect(doc.width).toBe(4);
    expect(doc.height).toBe(4);
    expect(getCell(doc, 2, 1)).toBe('green');
  });
});

describe('文档辅助与历史容量', () => {
  it('外接矩形与空图', () => {
    const doc = createDoc('infinite');
    expect(computeBounds(doc)).toBeNull();
    setCell(doc, -5, 3, 'red');
    setCell(doc, 2, -1, 'blue');
    expect(computeBounds(doc)).toEqual({ x: -5, y: -1, width: 8, height: 5 });
  });

  it('无限图纸默认导出范围为有色格外接矩形', () => {
    expect(createDoc('infinite').export.area).toEqual({ mode: 'bounds' });
    expect(createDoc('fixed', 3, 2).export.area).toEqual({ mode: 'full' });
  });

  it('历史最多 100 步并先淘汰最早完整操作', () => {
    const doc = createDoc('fixed', 5, 5);
    const h = new History();
    for (let i = 0; i < 105; i += 1) {
      h.push(makeEntry('绘制', { type: 'cells', changes: [{ x: i % 5, y: 0, before: null, after: 'red' }] }));
    }
    expect(h.undoSize).toBe(100);
    expect(h.redoSize).toBe(0);
    expect(h.undoLabel).toBe('绘制');
    while (h.canUndo) h.undo(doc);
    expect(h.canUndo).toBe(false);
    expect(h.redoSize).toBe(100);
    h.push(makeEntry('绘制', { type: 'cells', changes: [] }));
    expect(h.canRedo).toBe(false);
  });
});
