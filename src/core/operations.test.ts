import { describe, expect, it } from 'vitest';
import { createDoc, getCell, setCell, countColor, countColorsInRange } from './doc';
import { normalizeRect } from './geometry';
import { applyCommand, History, makeEntry } from './history';
import { planClearRect, planFillRect, planReplaceColor } from './operations';

describe('批量填充与清空', () => {
  it('反向选区 12×8 填充影响 96 格，清空可撤销', () => {
    const doc = createDoc('fixed', 30, 20);
    const rect = normalizeRect(15, 12, 4, 5);
    expect(rect).toEqual({ x: 4, y: 5, width: 12, height: 8 });
    const fill = planFillRect(doc, rect, 'red');
    expect(fill.ok).toBe(true);
    if (fill.ok && fill.command) applyCommand(doc, fill.command, 'redo');
    expect(doc.cells.size).toBe(96);
    const clear = planClearRect(doc, rect);
    expect(clear.ok).toBe(true);
    if (clear.ok && clear.command) applyCommand(doc, clear.command, 'redo');
    expect(doc.cells.size).toBe(0);
    if (fill.ok && fill.command) {
      applyCommand(doc, fill.command, 'redo');
      expect(doc.cells.size).toBe(96);
    }
  });

  it('填充同色不产生命令；清空空选区无命令', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 0, 0, 'red');
    const again = planFillRect(doc, { x: 0, y: 0, width: 1, height: 1 }, 'red');
    expect(again.ok && again.command).toBeNull();
    const clearBlank = planClearRect(doc, { x: 4, y: 4, width: 1, height: 1 });
    expect(clearBlank.ok && clearBlank.command).toBeNull();
  });

  it('超大选区与超限容量被拒绝', () => {
    const doc = createDoc('infinite');
    const huge = planFillRect(doc, { x: 0, y: 0, width: 2000, height: 2000 }, 'red');
    expect(huge.ok).toBe(false);
    const fixedDoc = createDoc('fixed', 5, 5);
    fixedDoc.cells.set('0,0', 'red');
    expect(planFillRect(fixedDoc, { x: 10, y: 10, width: 2, height: 2 }, 'red').ok).toBe(false);
  });
});

describe('颜色替换', () => {
  it('全图 10 红 2 蓝，选中 3 红替换为蓝 → 7 红 5 蓝，撤销恢复', () => {
    const doc = createDoc('fixed', 10, 10);
    for (let x = 0; x < 10; x += 1) setCell(doc, x, 0, 'red');
    setCell(doc, 0, 1, 'blue');
    setCell(doc, 1, 1, 'blue');
    const res = planReplaceColor(doc, { x: 0, y: 0, width: 3, height: 1 }, 'red', 'blue');
    expect(res.ok).toBe(true);
    if (!res.ok || !res.command) return;
    applyCommand(doc, res.command, 'redo');
    expect(countColor(doc, 'red')).toBe(7);
    expect(countColor(doc, 'blue')).toBe(5);
    const h = new History();
    h.push(makeEntry('颜色替换', res.command));
    h.undo(doc);
    expect(countColor(doc, 'red')).toBe(10);
    expect(countColor(doc, 'blue')).toBe(2);
  });

  it('无匹配、同色与错误颜色引用被拒绝', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 0, 0, 'red');
    expect(planReplaceColor(doc, { x: 0, y: 0, width: 5, height: 5 }, 'blue', 'red').ok).toBe(false);
    expect(planReplaceColor(doc, { x: 0, y: 0, width: 5, height: 5 }, 'red', 'red').ok).toBe(false);
    expect(planReplaceColor(doc, { x: 0, y: 0, width: 5, height: 5 }, 'red', 'nope').ok).toBe(false);
  });

  it('源色消失且目标色无说明时复制说明，撤销还原', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 0, 0, 'red');
    setCell(doc, 1, 0, 'blue');
    doc.legend.find((l) => l.colorId === 'red')!.label = '红枫';
    const res = planReplaceColor(doc, { x: 0, y: 0, width: 5, height: 5 }, 'red', 'blue');
    expect(res.ok).toBe(true);
    if (!res.ok || !res.command) return;
    expect(res.command.type).toBe('composite');
    const h = new History();
    applyCommand(doc, res.command, 'redo');
    h.push(makeEntry('颜色替换', res.command));
    expect(doc.legend.find((l) => l.colorId === 'blue')!.label).toBe('红枫');
    expect(countColor(doc, 'red')).toBe(0);
    h.undo(doc);
    expect(doc.legend.find((l) => l.colorId === 'blue')!.label).toBe('');
  });

  it('目标已有说明时保留目标原说明', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 0, 0, 'red');
    doc.legend.find((l) => l.colorId === 'red')!.label = '红枫';
    doc.legend.find((l) => l.colorId === 'blue')!.label = '蓝花';
    const res = planReplaceColor(doc, { x: 0, y: 0, width: 5, height: 5 }, 'red', 'blue');
    if (!res.ok || !res.command) throw new Error('应可替换');
    applyCommand(doc, res.command, 'redo');
    expect(doc.legend.find((l) => l.colorId === 'blue')!.label).toBe('蓝花');
  });

  it('自动写入的说明在用户手动修改后撤销不覆盖', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 0, 0, 'red');
    doc.legend.find((l) => l.colorId === 'red')!.label = '红枫';
    const res = planReplaceColor(doc, { x: 0, y: 0, width: 5, height: 5 }, 'red', 'blue');
    if (!res.ok || !res.command) throw new Error('应可替换');
    const h = new History();
    applyCommand(doc, res.command, 'redo');
    h.push(makeEntry('颜色替换', res.command));
    doc.legend.find((l) => l.colorId === 'blue')!.label = '手动改名';
    h.undo(doc);
    expect(doc.legend.find((l) => l.colorId === 'blue')!.label).toBe('手动改名');
    expect(getCell(doc, 0, 0)).toBe('red');
  });

  it('局部替换后源色仍在使用时不复制说明；范围计数正确', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 0, 0, 'red');
    setCell(doc, 4, 4, 'red');
    doc.legend.find((l) => l.colorId === 'red')!.label = '红枫';
    const counts = countColorsInRange(doc, { x: 0, y: 0, width: 1, height: 1 });
    expect(counts.get('red')).toBe(1);
    const res = planReplaceColor(doc, { x: 0, y: 0, width: 1, height: 1 }, 'red', 'blue');
    if (!res.ok || !res.command) throw new Error('应可替换');
    applyCommand(doc, res.command, 'redo');
    expect(doc.legend.find((l) => l.colorId === 'blue')!.label).toBe('');
    expect(countColor(doc, 'red')).toBe(1);
  });
});
