import { describe, expect, it } from 'vitest';
import {
  StampSession,
  areaConflict,
  hitAnnotationAt,
  resolveStampInput,
  sameAnnotationHit,
  splitGraphemes,
  validateStampText,
} from './annotations';
import { createDoc, getCell, setCell } from './doc';
import { applyCommand, History, makeEntry } from './history';
import type { AreaAnnotation, CellText } from './types';

const stamp = (
  text: string,
  colorMode: 'auto' | 'custom' = 'auto',
  customColor: string | null = null,
): CellText => ({ text, colorMode, customColor });

const area = (id: string, x: number, y: number, width: number, height: number): AreaAnnotation => ({
  id,
  x,
  y,
  width,
  height,
  text: '区域',
  colorMode: 'auto',
  customColor: null,
});

describe('单格字符输入校验（Unicode 扩展字素簇）', () => {
  it('接受常见单字素：中日文、字母、数字、★●◆▲与组合 emoji', () => {
    for (const ch of ['★', '●', '◆', '▲', '中', 'あ', 'A', '7', '👨‍👩‍👧‍👦']) {
      const res = validateStampText(ch);
      expect(res.ok, ch).toBe(true);
      if (res.ok) expect(res.char).toBe(ch);
    }
    expect(splitGraphemes('👨‍👩‍👧‍👦')).toHaveLength(1);
  });

  it('拒绝空白、换行、多字符、带空格与纯不可见字符', () => {
    for (const bad of ['', ' ', '   ', '\n', 'a\nb', 'ab', '★●', ' a', '\u200B', '\uFEFF', '\t']) {
      expect(validateStampText(bad).ok, JSON.stringify(bad)).toBe(false);
    }
    const multi = validateStampText('ab');
    expect(!multi.ok && multi.error).toContain('只能输入一个字符');
  });

  it('resolveStampInput：留空回退默认 ★，其余仍按单字素校验', () => {
    expect(resolveStampInput('')).toEqual({ ok: true, char: '★' });
    expect(resolveStampInput('中')).toEqual({ ok: true, char: '中' });
    expect(resolveStampInput('  ').ok).toBe(false);
    expect(resolveStampInput('ab').ok).toBe(false);
    expect(resolveStampInput('\u200B').ok).toBe(false);
  });
});

describe('单格盖印会话 StampSession', () => {
  it('空白与有色格均可盖印且保留颜色；固定边界截去越界', () => {
    const doc = createDoc('fixed', 3, 2);
    setCell(doc, 0, 0, 'red');
    const s = new StampSession(doc, stamp('★'));
    s.strokeTo(0, 0);
    s.strokeTo(2, 1);
    s.stampAt(5, 5);
    const cmd = s.finish();
    expect(cmd && cmd.type === 'cellTexts' ? cmd.changes.length : 0).toBe(3);
    expect(getCell(doc, 0, 0)).toBe('red');
    expect(doc.cellTexts.get('0,0')?.text).toBe('★');
    expect(doc.cellTexts.has('5,5')).toBe(false);
  });

  it('快拖路径无漏格，经过区域标注时跳过冲突格，其余继续', () => {
    const doc = createDoc('fixed', 6, 1);
    doc.areas.push(area('a1', 2, 0, 2, 1));
    const s = new StampSession(doc, stamp('●'));
    s.strokeTo(0, 0);
    s.strokeTo(5, 0);
    const cmd = s.finish();
    const xs = cmd && cmd.type === 'cellTexts' ? cmd.changes.map((c) => c.x).sort() : [];
    expect(xs).toEqual([0, 1, 4, 5]);
    expect(doc.cellTexts.has('2,0')).toBe(false);
    expect(doc.cellTexts.has('3,0')).toBe(false);
  });

  it('同格盖印替换旧内容与样式；重复经过保留最初旧值；一次撤销恢复整笔', () => {
    const doc = createDoc('fixed', 4, 1);
    doc.cellTexts.set('1,0', stamp('A', 'custom', '#123456'));
    const s = new StampSession(doc, stamp('★', 'custom', '#FFFFFF'));
    s.strokeTo(0, 0);
    s.strokeTo(3, 0);
    s.strokeTo(1, 0);
    const cmd = s.finish();
    if (!cmd || cmd.type !== 'cellTexts') throw new Error('应有盖印命令');
    expect(cmd.changes).toHaveLength(4);
    const replaced = cmd.changes.find((c) => c.x === 1)!;
    expect(replaced.before).toEqual(stamp('A', 'custom', '#123456'));
    expect(replaced.after).toEqual(stamp('★', 'custom', '#FFFFFF'));
    const h = new History();
    applyCommand(doc, cmd, 'redo');
    h.push(makeEntry('标注盖印', cmd));
    h.undo(doc);
    expect(doc.cellTexts.get('1,0')).toEqual(stamp('A', 'custom', '#123456'));
    expect(doc.cellTexts.has('0,0')).toBe(false);
    h.redo(doc);
    expect(doc.cellTexts.get('1,0')?.text).toBe('★');
  });

  it('同格重复盖印相同内容与样式不产生历史', () => {
    const doc = createDoc('fixed', 2, 2);
    doc.cellTexts.set('0,0', stamp('★'));
    const s = new StampSession(doc, stamp('★'));
    s.strokeTo(0, 0);
    expect(s.finish()).toBeNull();
  });
});

describe('标注命中与冲突', () => {
  it('区域任一格均算命中；单格按坐标命中；sameAnnotationHit 比较身份', () => {
    const doc = createDoc('fixed', 5, 5);
    doc.areas.push(area('a1', 1, 1, 2, 2));
    doc.cellTexts.set('4,4', stamp('★'));
    expect(hitAnnotationAt(doc, 2, 2)).toEqual({ kind: 'area', id: 'a1' });
    expect(hitAnnotationAt(doc, 4, 4)).toEqual({ kind: 'cell', x: 4, y: 4 });
    expect(hitAnnotationAt(doc, 0, 0)).toBeNull();
    expect(sameAnnotationHit({ kind: 'area', id: 'a1' }, { kind: 'area', id: 'a1' })).toBe(true);
    expect(sameAnnotationHit({ kind: 'cell', x: 1, y: 1 }, { kind: 'cell', x: 1, y: 1 })).toBe(true);
    expect(sameAnnotationHit({ kind: 'area', id: 'a1' }, { kind: 'cell', x: 1, y: 1 })).toBe(false);
    expect(sameAnnotationHit({ kind: 'area', id: 'a1' }, { kind: 'area', id: 'a2' })).toBe(false);
  });

  it('区域冲突：共享格子阻止、边缘相邻允许、覆盖单格阻止、编辑时排除自身', () => {
    const doc = createDoc('fixed', 8, 8);
    doc.areas.push(area('a1', 1, 1, 3, 2));
    doc.cellTexts.set('6,6', stamp('★'));
    expect(areaConflict(doc, { x: 3, y: 2, width: 2, height: 1 })).toEqual({ kind: 'area', id: 'a1' });
    expect(areaConflict(doc, { x: 4, y: 1, width: 2, height: 2 })).toBeNull();
    expect(areaConflict(doc, { x: 5, y: 5, width: 2, height: 2 })).toEqual({ kind: 'cell', x: 6, y: 6 });
    expect(areaConflict(doc, { x: 1, y: 1, width: 3, height: 2 }, 'a1')).toBeNull();
  });
});
