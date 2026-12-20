import { describe, expect, it } from 'vitest';
import { planAreaCreate, planAreaUpdate, planDeleteAnnotation } from './annotations';
import { createDoc, getCell, setCell } from './doc';
import { applyCommand, History, makeEntry } from './history';
import { planClearRect, planExtend, planFillRect, planReplaceColor } from './operations';
import type { AreaAnnotation, CellText } from './types';

const stamp = (
  text: string,
  colorMode: 'auto' | 'custom' = 'auto',
  customColor: string | null = null,
): CellText => ({ text, colorMode, customColor });

const area = (id: string, x: number, y: number, width: number, height: number, text = '区域'): AreaAnnotation => ({
  id,
  x,
  y,
  width,
  height,
  text,
  colorMode: 'auto',
  customColor: null,
});

describe('标注删除与区域编辑命令', () => {
  it('删除区域/单格标注可撤销和重做，且不影响颜色', () => {
    const doc = createDoc('fixed', 5, 5);
    setCell(doc, 2, 2, 'red');
    doc.areas.push(area('a1', 1, 1, 2, 2));
    doc.cellTexts.set('0,0', stamp('★'));
    const h = new History();
    const delArea = planDeleteAnnotation(doc, { kind: 'area', id: 'a1' })!;
    h.push(makeEntry('删除区域标注', delArea));
    applyCommand(doc, delArea, 'redo');
    expect(doc.areas).toHaveLength(0);
    h.undo(doc);
    expect(doc.areas).toHaveLength(1);
    h.redo(doc);
    expect(doc.areas).toHaveLength(0);

    const delCell = planDeleteAnnotation(doc, { kind: 'cell', x: 0, y: 0 })!;
    h.push(makeEntry('删除单格标注', delCell));
    applyCommand(doc, delCell, 'redo');
    expect(doc.cellTexts.has('0,0')).toBe(false);
    expect(getCell(doc, 2, 2)).toBe('red');
    h.undo(doc);
    expect(doc.cellTexts.get('0,0')?.text).toBe('★');
    expect(getCell(doc, 2, 2)).toBe('red');
  });

  it('区域创建/编辑命令：无变化不产生命令，撤销重做恢复文字与颜色模式', () => {
    const doc = createDoc('fixed', 6, 4);
    const a = area('a1', 0, 0, 3, 2, '第一版');
    const create = planAreaCreate(a)!;
    const h = new History();
    h.push(makeEntry('添加区域标注', create));
    applyCommand(doc, create, 'redo');
    expect(doc.areas).toHaveLength(1);
    const updated: AreaAnnotation = { ...a, text: '第二版', colorMode: 'custom', customColor: '#FF0000' };
    const update = planAreaUpdate(doc, 'a1', updated)!;
    h.push(makeEntry('编辑区域标注', update));
    applyCommand(doc, update, 'redo');
    expect(doc.areas[0].text).toBe('第二版');
    expect(doc.areas[0].colorMode).toBe('custom');
    expect(doc.areas[0].customColor).toBe('#FF0000');
    h.undo(doc);
    expect(doc.areas[0].text).toBe('第一版');
    expect(doc.areas[0].colorMode).toBe('auto');
    expect(planAreaUpdate(doc, 'a1', doc.areas[0])).toBeNull();
  });
});

describe('颜色与内容独立管理（FR-20）与扩展', () => {
  it('四种单元格状态互不干扰：橡皮/清空/填充/替换只改颜色，删除标注只改内容', () => {
    const doc = createDoc('fixed', 4, 2);
    setCell(doc, 0, 0, 'red');
    doc.cellTexts.set('1,0', stamp('★'));
    setCell(doc, 2, 0, 'blue');
    doc.cellTexts.set('2,0', stamp('●', 'custom', '#FFFFFF'));

    const erase = planClearRect(doc, { x: 2, y: 0, width: 1, height: 1 });
    if (erase.ok && erase.command) applyCommand(doc, erase.command, 'redo');
    expect(getCell(doc, 2, 0)).toBeNull();
    expect(doc.cellTexts.get('2,0')?.text).toBe('●');

    const fill = planFillRect(doc, { x: 1, y: 0, width: 1, height: 1 }, 'green-dark');
    if (fill.ok && fill.command) applyCommand(doc, fill.command, 'redo');
    expect(getCell(doc, 1, 0)).toBe('green-dark');
    expect(doc.cellTexts.get('1,0')?.text).toBe('★');

    const rep = planReplaceColor(doc, { x: 0, y: 0, width: 4, height: 2 }, 'red', 'blue');
    if (rep.ok && rep.command) applyCommand(doc, rep.command, 'redo');
    expect(getCell(doc, 0, 0)).toBe('blue');
    expect(doc.cellTexts.get('1,0')?.text).toBe('★');

    const clear = planClearRect(doc, { x: 1, y: 0, width: 1, height: 1 });
    if (clear.ok && clear.command) applyCommand(doc, clear.command, 'redo');
    expect(getCell(doc, 1, 0)).toBeNull();
    expect(doc.cellTexts.get('1,0')?.text).toBe('★');
  });

  it('向左上扩展同步移动单格标注与区域；撤销恢复原位置', () => {
    const doc = createDoc('fixed', 8, 8);
    doc.cellTexts.set('0,0', stamp('★'));
    doc.areas.push(area('a1', 3, 2, 2, 2));
    const plan = planExtend(doc, null, { top: 3, left: 4, bottom: 0, right: 0 });
    if (!plan.ok || !plan.command) throw new Error('应可扩展');
    applyCommand(doc, plan.command, 'redo');
    expect(doc.cellTexts.has('0,0')).toBe(false);
    expect(doc.cellTexts.get('4,3')?.text).toBe('★');
    expect(doc.areas[0]).toMatchObject({ id: 'a1', x: 7, y: 5, width: 2, height: 2 });
    applyCommand(doc, plan.command, 'undo');
    expect(doc.cellTexts.get('0,0')?.text).toBe('★');
    expect(doc.areas[0]).toMatchObject({ x: 3, y: 2 });
  });
});
