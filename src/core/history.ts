import { keyOf, parseKey, rectContains } from './geometry';
import {
  MAX_HISTORY_BYTES,
  MAX_HISTORY_ENTRIES,
  type AreaAnnotation,
  type AreaChange,
  type CellText,
  type CellTextChange,
  type Command,
  type GridDoc,
  type HistoryEntry,
  type LegendChange,
  type MarkChange,
  type Rect,
} from './types';

export interface ApplyResult {
  /** 仅扩展操作会返回选区变化 */
  selection?: Rect | null;
}

function applyCells(
  doc: GridDoc,
  changes: Array<{ x: number; y: number; before: string | null; after: string | null }>,
  dir: 'undo' | 'redo',
): void {
  for (const c of changes) {
    const value = dir === 'undo' ? c.before : c.after;
    const key = keyOf(c.x, c.y);
    if (value === null) doc.cells.delete(key);
    else doc.cells.set(key, value);
  }
}

function cloneCell(t: CellText): CellText {
  return { text: t.text, colorMode: t.colorMode, customColor: t.customColor };
}

function cloneAreaAnn(a: AreaAnnotation): AreaAnnotation {
  return { ...a };
}

function applyCellTexts(doc: GridDoc, changes: CellTextChange[], dir: 'undo' | 'redo'): void {
  for (const c of changes) {
    const value = dir === 'undo' ? c.before : c.after;
    const key = keyOf(c.x, c.y);
    if (value === null) doc.cellTexts.delete(key);
    else doc.cellTexts.set(key, cloneCell(value));
  }
}

function applyAreas(doc: GridDoc, changes: AreaChange[], dir: 'undo' | 'redo'): void {
  for (const c of changes) {
    const value = dir === 'undo' ? c.before : c.after;
    const idx = doc.areas.findIndex((a) => a.id === c.id);
    if (value === null) {
      if (idx >= 0) doc.areas.splice(idx, 1);
    } else if (idx >= 0) {
      doc.areas[idx] = cloneAreaAnn(value);
    } else {
      doc.areas.push(cloneAreaAnn(value));
    }
  }
}

function applyMarks(doc: GridDoc, changes: MarkChange[], dir: 'undo' | 'redo'): void {
  for (const c of changes) {
    const value = dir === 'undo' ? c.before : c.after;
    const key = keyOf(c.x, c.y);
    if (value === null) doc.marks.delete(key);
    else doc.marks.set(key, value);
  }
}

function applyLegendChange(doc: GridDoc, change: LegendChange, dir: 'undo' | 'redo'): void {
  const entry = doc.legend.find((l) => l.colorId === change.colorId);
  if (!entry) return;
  const expected = dir === 'undo' ? change.after : change.before;
  const next = dir === 'undo' ? change.before : change.after;
  // 自动写入的说明：仅当当前值仍等于本次写入值时回滚/重放，不覆盖用户之后的手动编辑
  if (change.lenient && entry.label !== expected) return;
  entry.label = next;
}

/** 在文档上执行命令的正向（redo）或逆向（undo）操作 */
export function applyCommand(doc: GridDoc, command: Command, dir: 'undo' | 'redo'): ApplyResult {
  switch (command.type) {
    case 'cells':
      applyCells(doc, command.changes, dir);
      return {};
    case 'cellTexts':
      applyCellTexts(doc, command.changes, dir);
      return {};
    case 'areas':
      applyAreas(doc, command.changes, dir);
      return {};
    case 'marks':
      applyMarks(doc, command.changes, dir);
      return {};
    case 'legend':
      for (const c of command.changes) applyLegendChange(doc, c, dir);
      return {};
    case 'extend': {
      if (dir === 'redo') {
        const next = new Map<string, string>();
        for (const [key, color] of doc.cells) {
          const [x, y] = parseKey(key);
          next.set(keyOf(x + command.dx, y + command.dy), color);
        }
        doc.cells = next;
        const nextTexts = new Map<string, CellText>();
        for (const [key, t] of doc.cellTexts) {
          const [x, y] = parseKey(key);
          nextTexts.set(keyOf(x + command.dx, y + command.dy), cloneCell(t));
        }
        doc.cellTexts = nextTexts;
        doc.areas = doc.areas.map((a) => ({
          ...cloneAreaAnn(a),
          x: a.x + command.dx,
          y: a.y + command.dy,
        }));
        const nextMarks = new Map<string, string>();
        for (const [key, colorId] of doc.marks) {
          const [x, y] = parseKey(key);
          nextMarks.set(keyOf(x + command.dx, y + command.dy), colorId);
        }
        doc.marks = nextMarks;
        doc.width = command.newWidth;
        doc.height = command.newHeight;
        doc.export = { ...doc.export, area: { ...command.afterArea } };
        return { selection: command.afterSelection };
      }
      const prev = new Map<string, string>();
      for (const [key, color] of doc.cells) {
        const [x, y] = parseKey(key);
        prev.set(keyOf(x - command.dx, y - command.dy), color);
      }
      doc.cells = prev;
      const prevTexts = new Map<string, CellText>();
      for (const [key, t] of doc.cellTexts) {
        const [x, y] = parseKey(key);
        prevTexts.set(keyOf(x - command.dx, y - command.dy), cloneCell(t));
      }
      doc.cellTexts = prevTexts;
      doc.areas = doc.areas.map((a) => ({
        ...cloneAreaAnn(a),
        x: a.x - command.dx,
        y: a.y - command.dy,
      }));
      const prevMarks = new Map<string, string>();
      for (const [key, colorId] of doc.marks) {
        const [x, y] = parseKey(key);
        prevMarks.set(keyOf(x - command.dx, y - command.dy), colorId);
      }
      doc.marks = prevMarks;
      doc.width = command.oldWidth;
      doc.height = command.oldHeight;
      doc.export = { ...doc.export, area: { ...command.beforeArea } };
      return { selection: command.beforeSelection };
    }
    case 'composite': {
      let result: ApplyResult = {};
      if (dir === 'redo') {
        for (const c of command.commands) {
          const r = applyCommand(doc, c, 'redo');
          if (r.selection !== undefined) result = r;
        }
        return result;
      }
      for (let i = command.commands.length - 1; i >= 0; i -= 1) {
        const r = applyCommand(doc, command.commands[i], 'undo');
        if (r.selection !== undefined) result = r;
      }
      return result;
    }
    default:
      return {};
  }
}

/** 粗略估算命令占用字节数，用于 64 MiB 历史上限 */
export function estimateCommandBytes(command: Command): number {
  switch (command.type) {
    case 'cells':
      // 每格约 80 字节（坐标、两个颜色引用与对象开销）
      return 64 + command.changes.length * 80;
    case 'cellTexts':
      return (
        96 +
        command.changes.reduce(
          (n, c) => n + 128 + ((c.before?.text.length ?? 0) + (c.after?.text.length ?? 0)) * 2,
          0,
        )
      );
    case 'areas':
      return (
        128 +
        command.changes.reduce(
          (n, c) => n + 192 + ((c.before?.text.length ?? 0) + (c.after?.text.length ?? 0)) * 2,
          0,
        )
      );
    case 'marks':
      return 64 + command.changes.length * 80;
    case 'legend':
      return 128 + command.changes.reduce((n, c) => n + (c.before.length + c.after.length) * 2 + 96, 0);
    case 'extend':
      return 512;
    case 'composite':
      return 64 + command.commands.reduce((n, c) => n + estimateCommandBytes(c), 0);
    default:
      return 256;
  }
}

export function makeEntry(label: string, command: Command): HistoryEntry {
  return { label, command, bytes: estimateCommandBytes(command) };
}

/** 仅管理绘图历史：最多 100 步或 64 MiB，先淘汰最早完整操作 */
export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private undoBytes = 0;
  private redoBytes = 0;

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** 当前可撤销条数（用于测试） */
  get undoSize(): number {
    return this.undoStack.length;
  }

  get redoSize(): number {
    return this.redoStack.length;
  }

  get totalBytes(): number {
    return this.undoBytes + this.redoBytes;
  }

  push(entry: HistoryEntry): void {
    this.clearRedo();
    this.undoStack.push(entry);
    this.undoBytes += entry.bytes;
    this.trim();
  }

  undo(doc: GridDoc): { entry: HistoryEntry; result: ApplyResult } | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.undoBytes -= entry.bytes;
    const result = applyCommand(doc, entry.command, 'undo');
    this.redoStack.push(entry);
    this.redoBytes += entry.bytes;
    return { entry, result };
  }

  redo(doc: GridDoc): { entry: HistoryEntry; result: ApplyResult } | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.redoBytes -= entry.bytes;
    const result = applyCommand(doc, entry.command, 'redo');
    this.undoStack.push(entry);
    this.undoBytes += entry.bytes;
    return { entry, result };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.undoBytes = 0;
    this.redoBytes = 0;
  }

  private clearRedo(): void {
    this.redoStack = [];
    this.redoBytes = 0;
  }

  get undoLabel(): string | null {
    const e = this.undoStack[this.undoStack.length - 1];
    return e ? e.label : null;
  }

  get redoLabel(): string | null {
    const e = this.redoStack[this.redoStack.length - 1];
    return e ? e.label : null;
  }

  private trim(): void {
    while (
      (this.undoStack.length > MAX_HISTORY_ENTRIES || this.undoBytes > MAX_HISTORY_BYTES) &&
      this.undoStack.length > 1
    ) {
      const removed = this.undoStack.shift();
      if (removed) this.undoBytes -= removed.bytes;
    }
  }
}

/** 遍历矩形内已有有色格的数量 */
export function coloredInRect(doc: GridDoc, rect: Rect): number {
  let n = 0;
  for (const key of doc.cells.keys()) {
    const [x, y] = parseKey(key);
    if (rectContains(rect, x, y)) n += 1;
  }
  return n;
}
