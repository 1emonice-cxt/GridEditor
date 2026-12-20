import { describe, expect, it } from 'vitest';
import { computeContentBounds, countMarkColorsInRange, createDoc } from './doc';
import { applyCommand } from './history';
import {
  MarkSession,
  getMark,
  inVertexBounds,
  nearestVertex,
  planDeleteMark,
  planSetMark,
  resolveMarkColorId,
} from './marks';
import { planExtend } from './operations';
import { MAX_MARKS } from './types';

describe('标记：交叉点范围与基础命令', () => {
  it('标记图例计数：只统计导出范围内（含边界顶点）的标记', () => {
    const doc = createDoc('fixed', 4, 3);
    doc.marks.set('0,0', 'red');
    doc.marks.set('1,0', 'red');
    doc.marks.set('3,2', 'blue');
    doc.marks.set('4,3', 'blue');
    const counts = countMarkColorsInRange(doc, { x: 1, y: 0, width: 1, height: 2 });
    expect([...counts.keys()].sort()).toEqual(['red']);
    expect(counts.get('red')).toBe(1);
    // 含边界顶点：1×1 单元格范围 (2,1) 覆盖顶点 x2..3、y1..2，包含蓝色标记 (3,2)
    const corner = countMarkColorsInRange(doc, { x: 2, y: 1, width: 1, height: 1 });
    expect([...corner.keys()].sort()).toEqual(['blue']);
    const all = countMarkColorsInRange(doc, { x: 0, y: 0, width: 4, height: 3 });
    expect(all.get('red')).toBe(2);
    expect(all.get('blue')).toBe(2);
  });

  it('固定图纸顶点范围为 0..W、0..H（含两端）；无限图纸任意整数', () => {
    const fixed = createDoc('fixed', 4, 3);
    expect(inVertexBounds(fixed, 0, 0)).toBe(true);
    expect(inVertexBounds(fixed, 4, 3)).toBe(true);
    expect(inVertexBounds(fixed, 5, 3)).toBe(false);
    expect(inVertexBounds(fixed, -1, 0)).toBe(false);
    const inf = createDoc('infinite');
    expect(inVertexBounds(inf, -100, 250)).toBe(true);
    expect(inVertexBounds(inf, 1.5, 2)).toBe(false);
  });

  it('最近交叉点四舍五入；所选标记颜色不在调色盘时回退第一个颜色', () => {
    expect(nearestVertex(1.4, 2.6)).toEqual([1, 3]);
    const doc = createDoc('fixed', 2, 2);
    doc.palette = [{ id: 'g', hex: '#579F58' }];
    expect(resolveMarkColorId(doc, 'red')).toBe('g');
    expect(resolveMarkColorId(doc, 'g')).toBe('g');
  });

  it('planSetMark / planDeleteMark：同色无命令、替换与删除可撤销重做、越界与无效颜色拒绝', () => {
    const doc = createDoc('fixed', 4, 3);
    const c1 = planSetMark(doc, 2, 2, 'red');
    expect(c1).toMatchObject({ type: 'marks', changes: [{ x: 2, y: 2, before: null, after: 'red' }] });
    if (!c1) throw new Error('应生成命令');
    applyCommand(doc, c1, 'redo');
    expect(getMark(doc, 2, 2)).toBe('red');
    expect(planSetMark(doc, 2, 2, 'red')).toBeNull();
    expect(planSetMark(doc, 2, 2, 'blue')).toMatchObject({
      type: 'marks',
      changes: [{ x: 2, y: 2, before: 'red', after: 'blue' }],
    });
    const del = planDeleteMark(doc, 2, 2);
    expect(del).toMatchObject({ type: 'marks', changes: [{ x: 2, y: 2, before: 'red', after: null }] });
    expect(planDeleteMark(doc, 1, 1)).toBeNull();
    expect(planSetMark(doc, 5, 2, 'red')).toBeNull();
    expect(planSetMark(doc, 2, 2, 'nope')).toBeNull();
    if (!del) throw new Error('应生成删除命令');
    applyCommand(doc, del, 'redo');
    expect(getMark(doc, 2, 2)).toBeNull();
    applyCommand(doc, del, 'undo');
    expect(getMark(doc, 2, 2)).toBe('red');
  });

  it('达到数量上限后不再新增但允许替换既有标记', () => {
    const doc = createDoc('fixed', 2, 2);
    doc.marks = new Map([['1,1', 'red']]);
    Object.defineProperty(doc.marks, 'size', { get: () => MAX_MARKS });
    expect(planSetMark(doc, 0, 0, 'red')).toBeNull();
    expect(planSetMark(doc, 1, 1, 'blue')).toMatchObject({
      changes: [{ x: 1, y: 1, before: 'red', after: 'blue' }],
    });
    const session = new MarkSession(doc, 'red');
    session.strokeTo(0, 0);
    expect(session.limitReached).toBe(true);
    expect(doc.marks.has('0,0')).toBe(false);
    expect(session.finish()).toBeNull();
  });
});

describe('连续放置会话 MarkSession', () => {
  it('一次拖动沿路径补齐并生成一条 marks 命令；重复经过保留最初旧值；撤销恢复整笔', () => {
    const doc = createDoc('fixed', 6, 4);
    doc.marks.set('2,1', 'red');
    const s = new MarkSession(doc, 'blue');
    s.strokeTo(1, 1);
    s.strokeTo(4, 1);
    // 再拖回已触及的交叉点
    s.strokeTo(3, 1);
    const cmd = s.finish();
    expect(cmd).toMatchObject({ type: 'marks' });
    if (!cmd || cmd.type !== 'marks') throw new Error('应生成 marks 命令');
    expect(cmd.changes).toEqual([
      { x: 1, y: 1, before: null, after: 'blue' },
      { x: 2, y: 1, before: 'red', after: 'blue' },
      { x: 3, y: 1, before: null, after: 'blue' },
      { x: 4, y: 1, before: null, after: 'blue' },
    ]);
    applyCommand(doc, cmd, 'undo');
    expect(getMark(doc, 2, 1)).toBe('red');
    expect(doc.marks.size).toBe(1);
    applyCommand(doc, cmd, 'redo');
    expect(doc.marks.size).toBe(4);
    expect(getMark(doc, 4, 1)).toBe('blue');
  });

  it('无实际变化不写历史；越界交叉点直接跳过；固定图纸允许边界顶点 W、H', () => {
    const doc = createDoc('fixed', 6, 4);
    const same = new MarkSession(doc, 'red');
    same.strokeTo(1, 1);
    same.finish();
    const noop = new MarkSession(doc, 'red');
    noop.strokeTo(1, 1);
    expect(noop.finish()).toBeNull();

    const edge = new MarkSession(doc, 'red');
    edge.strokeTo(6, 4);
    edge.strokeTo(7, 4);
    const cmd = edge.finish();
    if (!cmd || cmd.type !== 'marks') throw new Error('应生成 marks 命令');
    expect(cmd.changes).toEqual([{ x: 6, y: 4, before: null, after: 'red' }]);
    applyCommand(doc, cmd, 'redo');
    expect(doc.marks.get('6,4')).toBe('red');
    expect(doc.marks.has('7,4')).toBe(false);

    const out = new MarkSession(doc, 'red');
    out.strokeTo(-1, 0);
    expect(out.finish()).toBeNull();
    expect(doc.marks.has('-1,0')).toBe(false);
  });
});

describe('标记与扩展、内容外接矩形', () => {
  it('向左上扩展时标记随图纸整体平移，撤销恢复原位', () => {
    const doc = createDoc('fixed', 3, 2);
    doc.marks.set('2,1', 'red');
    const plan = planExtend(doc, null, { top: 1, left: 2, bottom: 0, right: 0 });
    if (!plan.ok || !plan.command) throw new Error('应可扩展');
    applyCommand(doc, plan.command, 'redo');
    expect(doc.marks.size).toBe(1);
    expect(doc.marks.get('4,2')).toBe('red');
    applyCommand(doc, plan.command, 'undo');
    expect(doc.marks.size).toBe(1);
    expect(doc.marks.get('2,1')).toBe('red');
  });

  it('导出外接矩形包含标记周围格：固定图纸裁剪到图内、无限图纸保留负坐标', () => {
    const fixed = createDoc('fixed', 3, 2);
    fixed.marks.set('2,1', 'red');
    expect(computeContentBounds(fixed)).toEqual({ x: 1, y: 0, width: 2, height: 2 });
    const corner = createDoc('fixed', 3, 2);
    corner.marks.set('0,0', 'red');
    expect(computeContentBounds(corner)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    const inf = createDoc('infinite');
    inf.marks.set('-1,-1', 'red');
    expect(computeContentBounds(inf)).toEqual({ x: -2, y: -2, width: 2, height: 2 });
  });
});
