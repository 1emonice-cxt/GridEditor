import { applyCommand, History, makeEntry } from '../core/history';
import {
  StampSession,
  areaConflict,
  findAreaById,
  makeAreaId,
  planAreaCreate,
  planAreaUpdate,
  planDeleteAnnotation,
  resolveStampInput,
  type AnnotationHit,
} from '../core/annotations';
import { layoutAreaText } from '../core/annotationText';
import {
  MarkSession,
  getMark,
  planDeleteMark,
  resolveMarkColorId,
} from '../core/marks';
import {
  findColorByHex,
  makeColorId,
  normalizeHex,
} from '../core/colors';
import { createDoc, computeBounds, countColorInRange } from '../core/doc';
import type { TextMeasurer } from '../core/exportLayout';
import { clampRectToDoc, keyOf, normalizeRect, rectsEqual } from '../core/geometry';
import {
  StrokeSession,
  planClearRect,
  planExtend,
  planFillRect,
  planReplaceColor,
  validateExtend,
  type ExtendDeltas,
} from '../core/operations';
import {
  contentSignature,
  parseProjectFile,
  ProjectFileError,
  serializeProject,
} from '../core/projectFile';
import { MAX_AREAS, MAX_CANVAS_AREA, MAX_CANVAS_DIM, MAX_MARKS } from '../core/types';
import type {
  AreaAnnotation,
  CellText,
  Command,
  ExportArea,
  ExportSettings,
  GridDoc,
  Rect,
  TextColorMode,
  Tool,
} from '../core/types';
import {
  FileOpError,
  canUseFileSystemAccess,
  downloadProjectCopy,
  openProjectFile,
  saveAsProjectFile,
  saveToHandle,
  stripExtension,
} from '../services/fileAdapter';
import { deleteDraft, makeDraftId, putDraft, type DraftRecord } from '../services/draftDb';
import {
  createInitialState,
  makeId,
  type AnnotateMode,
  type AreaDraft,
  type DialogState,
  type EditorState,
  type Toast,
  type UnsavedChoice,
} from './state';

export const BASE_CELL = 28;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
const FIT_MIN_ZOOM = 0.01;
const FIT_MAX_ZOOM = 4;
const AUTOSAVE_IDLE_MS = 3000;
const AUTOSAVE_MAX_MS = 30000;

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private history = new History();
  private stroke: StrokeSession | null = null;
  private stamp: StampSession | null = null;
  private markSession: MarkSession | null = null;
  private selAnchor: [number, number] | null = null;
  private toastSeq = 0;
  private toastTimers = new Map<number, number>();
  private autosaveDebounce: number | null = null;
  private autosaveMax: number | null = null;
  private draftRevision = 0;
  private latestDraftRevision = 0;
  private writeQueue: Promise<void> = Promise.resolve();
  private activeDraftId: string | null = null;
  private fileBusy = false;

  constructor() {
    this.state = createInitialState(makeId());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): EditorState => this.state;

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private set(patch: Partial<EditorState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  /* ---------- 提示与对话框 ---------- */

  toast(kind: Toast['kind'], message: string, duration = 4200): void {
    const id = ++this.toastSeq;
    this.set({ toasts: [...this.state.toasts, { id, kind, message }] });
    if (typeof window !== 'undefined') {
      const timer = window.setTimeout(() => {
        this.toastTimers.delete(id);
        this.dismissToast(id);
      }, duration);
      this.toastTimers.set(id, timer);
    }
  }

  dismissToast(id: number): void {
    const timer = this.toastTimers.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.toastTimers.delete(id);
    }
    if (this.state.toasts.some((t) => t.id === id)) {
      this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) });
    }
  }

  private showMessage(title: string, message: string): Promise<void> {
    return new Promise((resolve) => {
      const dialog: DialogState = {
        kind: 'message',
        title,
        message,
        resolve: () => {
          this.set({ dialog: null });
          resolve();
        },
      };
      this.set({ dialog });
    });
  }

  private askUnsaved(reason: string): Promise<UnsavedChoice> {
    return new Promise((resolve) => {
      const dialog: DialogState = {
        kind: 'unsaved',
        reason,
        resolve: (choice) => {
          this.set({ dialog: null });
          resolve(choice);
        },
      };
      this.set({ dialog });
    });
  }

  private askConfirmDownload(fileName: string, isSaveAs: boolean): Promise<boolean> {
    return new Promise((resolve) => {
      const dialog: DialogState = {
        kind: 'confirm-download',
        fileName,
        isSaveAs,
        resolve: (ok) => {
          this.set({ dialog: null });
          resolve(ok);
        },
      };
      this.set({ dialog });
    });
  }

  askConfirmDiscardDraft(projectName: string): Promise<boolean> {
    return new Promise((resolve) => {
      const dialog: DialogState = {
        kind: 'confirm-discard-draft',
        projectName,
        resolve: (ok) => {
          this.set({ dialog: null });
          resolve(ok);
        },
      };
      this.set({ dialog });
    });
  }

  /* ---------- 文档变更与草稿自动保存 ---------- */

  computeDirty(doc: GridDoc, baseline: string | null): boolean {
    if (baseline === null) return true;
    return contentSignature(doc) !== baseline;
  }

  private syncHistoryFlags(): void {
    this.state = {
      ...this.state,
      history: {
        canUndo: this.history.canUndo,
        canRedo: this.history.canRedo,
        undoLabel: this.history.undoLabel,
        redoLabel: this.history.redoLabel,
      },
    };
  }

  /** 无持久数据变化（如绘制过程中的实时上色）时只触发画布重绘 */
  private bumpRender(): void {
    this.state = { ...this.state, docRevision: this.state.docRevision + 1 };
    this.emit();
  }

  /** 提交一次持久数据变更：重新计算未保存标记、重绘并安排自动保存 */
  private commitChange(): void {
    const dirty = this.computeDirty(this.state.doc, this.state.savedBaseline);
    this.state = {
      ...this.state,
      docRevision: this.state.docRevision + 1,
      dirty,
    };
    this.emit();
    this.scheduleAutosave();
  }

  private scheduleAutosave(): void {
    if (typeof window === 'undefined') return;
    if (this.state.screen !== 'editor') return;
    if (this.autosaveDebounce !== null) window.clearTimeout(this.autosaveDebounce);
    this.autosaveDebounce = window.setTimeout(() => {
      this.autosaveDebounce = null;
      this.flushDraft();
    }, AUTOSAVE_IDLE_MS);
    if (this.autosaveMax === null) {
      this.autosaveMax = window.setTimeout(() => {
        this.autosaveMax = null;
        this.flushDraft();
      }, AUTOSAVE_MAX_MS);
    }
  }

  private cancelAutosaveTimers(): void {
    if (typeof window === 'undefined') return;
    if (this.autosaveDebounce !== null) {
      window.clearTimeout(this.autosaveDebounce);
      this.autosaveDebounce = null;
    }
    if (this.autosaveMax !== null) {
      window.clearTimeout(this.autosaveMax);
      this.autosaveMax = null;
    }
  }

  /** 将当前未保存内容写入本地草稿（串行队列 + 修订号防旧写覆盖新写） */
  flushDraft(): void {
    this.cancelAutosaveTimers();
    if (this.state.screen !== 'editor') return;
    if (!this.state.dirty) {
      if (this.activeDraftId) this.clearCurrentDraft();
      return;
    }
    const id = makeDraftId(this.state.sessionId, this.state.projectId);
    const record: DraftRecord = {
      id,
      sessionId: this.state.sessionId,
      projectId: this.state.projectId,
      projectName: this.state.projectName,
      updatedAt: Date.now(),
      revision: ++this.draftRevision,
      content: serializeProject(this.state.doc),
      savedBaseline: this.state.savedBaseline,
    };
    this.activeDraftId = id;
    this.latestDraftRevision = record.revision;
    this.set({ draftStatus: { state: 'saving' } });
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        const res = await putDraft(record);
        const currentId = makeDraftId(this.state.sessionId, this.state.projectId);
        if (
          res === 'written' &&
          record.revision === this.latestDraftRevision &&
          this.state.screen === 'editor' &&
          currentId === record.id
        ) {
          this.set({ draftStatus: { state: 'saved', at: Date.now() } });
        }
      } catch {
        if (record.revision === this.latestDraftRevision && this.state.screen === 'editor') {
          this.set({ draftStatus: { state: 'error', message: '草稿保存失败，请手动保存工程副本' } });
        }
      }
    });
  }

  /** 页面隐藏/关闭时的尽力写入（不等待结果） */
  flushDraftNow(): void {
    if (this.state.screen === 'editor' && this.state.dirty) {
      this.flushDraft();
    }
  }

  private queueDeleteDraft(id: string): void {
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await deleteDraft(id);
      } catch {
        /* 草稿删除失败不影响主流程 */
      }
    });
  }

  /** 清除当前工程的草稿（手动保存成功/放弃修改后调用；写入队列保证顺序） */
  private clearCurrentDraft(): void {
    this.cancelAutosaveTimers();
    const id = this.activeDraftId ?? makeDraftId(this.state.sessionId, this.state.projectId);
    this.activeDraftId = null;
    this.latestDraftRevision = ++this.draftRevision;
    this.queueDeleteDraft(id);
    if (this.state.draftStatus.state !== 'idle') this.set({ draftStatus: { state: 'idle' } });
  }

  private discardProjectDraft(sessionId: string, projectId: string): void {
    this.cancelAutosaveTimers();
    const id = makeDraftId(sessionId, projectId);
    if (this.activeDraftId === id) this.activeDraftId = null;
    this.latestDraftRevision = ++this.draftRevision;
    this.queueDeleteDraft(id);
  }

  /* ---------- 项目生命周期 ---------- */

  private resetEditorSession(
    doc: GridDoc,
    opts: {
      name: string;
      baseline: string | null;
      handle: FileSystemFileHandle | null;
      saveMode: 'direct' | 'download' | null;
    },
  ): void {
    const colorId = doc.palette.some((c) => c.id === 'green-dark')
      ? 'green-dark'
      : doc.palette[0]?.id ?? 'green-dark';
    this.selAnchor = null;
    this.stroke = null;
    this.stamp = null;
    this.markSession = null;
    const markColorId = doc.palette.some((c) => c.id === 'red') ? 'red' : doc.palette[0]?.id ?? 'red';
    this.state = {
      ...this.state,
      screen: 'editor',
      projectId: makeId(),
      projectName: opts.name,
      doc,
      savedBaseline: opts.baseline,
      saveMode: opts.saveMode,
      fileHandle: opts.handle,
      docRevision: this.state.docRevision + 1,
      dirty: this.computeDirty(doc, opts.baseline),
      tool: 'brush',
      brushSize: 1,
      colorId,
      selection: null,
      dragSelection: null,
      pointer: null,
      showGuideH: false,
      showGuideV: false,
      annotateMode: 'cell',
      stampInput: '★',
      stampChar: '★',
      stampError: null,
      annotationColorMode: 'auto',
      annotationCustomColor: '#111111',
      areaDraft: null,
      markColorId,
      markHover: null,
      view: { zoom: 1, offsetX: 0, offsetY: 0 },
      pendingFit: true,
      draftStatus: { state: 'idle' },
      exportOpen: false,
      pickArea: { active: false, rect: null },
      dialog: null,
      busy: false,
      busyLabel: '',
      exporting: false,
      history: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null },
    };
    this.emit();
  }

  /** 离开当前工程前处理未保存内容：保存 / 不保存 / 取消；保存失败或取消则返回 false */
  private async confirmLeaveCurrent(reason: string): Promise<boolean> {
    if (this.state.screen !== 'editor') return true;
    if (!this.state.dirty) return true;
    const choice = await this.askUnsaved(reason);
    if (choice === 'cancel') return false;
    if (choice === 'save') return this.saveProject();
    return true;
  }

  async newProject(
    mode: 'fixed' | 'infinite',
    width = 0,
    height = 0,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.fileBusy) return { ok: false, error: '正在处理其他文件操作，请稍候' };
    if (mode === 'fixed') {
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        return { ok: false, error: '宽和高必须为正整数' };
      }
      if (width > MAX_CANVAS_DIM || height > MAX_CANVAS_DIM) {
        return { ok: false, error: `宽和高不能超过 ${MAX_CANVAS_DIM}` };
      }
      if (width * height > MAX_CANVAS_AREA) {
        return { ok: false, error: '图纸总格数超过上限' };
      }
    }
    const prev = {
      sessionId: this.state.sessionId,
      projectId: this.state.projectId,
      screen: this.state.screen,
    };
    const can = await this.confirmLeaveCurrent(mode === 'fixed' ? '新建图纸' : '新建无限图纸');
    if (!can) return { ok: false, error: '已取消新建' };
    const doc = createDoc(mode, width, height);
    this.history.clear();
    if (prev.screen === 'editor') this.discardProjectDraft(prev.sessionId, prev.projectId);
    this.resetEditorSession(doc, {
      name: '未命名工程',
      baseline: contentSignature(doc),
      handle: null,
      saveMode: null,
    });
    this.toast(
      'success',
      mode === 'fixed' ? `已新建固定图纸 ${width} × ${height}` : '已新建无限图纸（原点位于视图中心）',
    );
    return { ok: true };
  }

  async openProject(): Promise<boolean> {
    if (this.fileBusy) return false;
    // 1. 先读取并校验候选文件（失败不触碰当前图纸）
    let candidate: { doc: GridDoc; name: string; handle: FileSystemFileHandle | null };
    try {
      const opened = await openProjectFile();
      const doc = parseProjectFile(opened.text);
      candidate = {
        doc,
        name: stripExtension(opened.name) || '未命名工程',
        handle: opened.handle,
      };
    } catch (err) {
      if (err instanceof FileOpError && err.code === 'cancelled') return false;
      const title = err instanceof ProjectFileError ? '无法打开工程' : '打开失败';
      const msg = err instanceof Error ? err.message : '未知错误';
      await this.showMessage(title, `${msg}\n\n当前图纸未被修改。`);
      return false;
    }
    // 2. 处理当前工程的未保存内容
    const prev = {
      sessionId: this.state.sessionId,
      projectId: this.state.projectId,
      screen: this.state.screen,
    };
    const can = await this.confirmLeaveCurrent('打开其他工程');
    if (!can) return false;
    // 3. 校验通过且离开确认后才切换
    this.history.clear();
    if (prev.screen === 'editor') this.discardProjectDraft(prev.sessionId, prev.projectId);
    const direct = candidate.handle !== null;
    this.resetEditorSession(candidate.doc, {
      name: candidate.name,
      baseline: contentSignature(candidate.doc),
      handle: direct ? candidate.handle : null,
      saveMode: direct ? 'direct' : 'download',
    });
    this.toast('success', `已打开工程：${candidate.name}`);
    return true;
  }

  /** 保存成功后的统一处理：更新保存基准、关联与草稿（只将已写入的版本标记为保存成功） */
  private applySaveSuccess(
    content: string,
    fileName: string,
    mode: 'direct' | 'download',
    handle: FileSystemFileHandle | null,
    updateName: boolean,
  ): void {
    const dirty = this.computeDirty(this.state.doc, content);
    if (updateName) {
      const newName = stripExtension(fileName);
      if (newName) this.state = { ...this.state, projectName: newName };
    }
    this.state = {
      ...this.state,
      savedBaseline: content,
      saveMode: mode,
      fileHandle: handle,
      dirty,
      docRevision: this.state.docRevision + 1,
    };
    if (!dirty) {
      this.cancelAutosaveTimers();
      const id = this.activeDraftId ?? makeDraftId(this.state.sessionId, this.state.projectId);
      this.activeDraftId = null;
      this.latestDraftRevision = ++this.draftRevision;
      this.queueDeleteDraft(id);
      this.state = { ...this.state, draftStatus: { state: 'idle' } };
    } else {
      this.scheduleAutosave();
    }
    this.emit();
  }

  async saveProject(): Promise<boolean> {
    if (this.fileBusy) return false;
    if (this.state.screen !== 'editor') return false;
    const content = serializeProject(this.state.doc);
    if (this.state.fileHandle && this.state.saveMode === 'direct') {
      this.fileBusy = true;
      this.set({ busy: true, busyLabel: '正在保存…' });
      try {
        const outcome = await saveToHandle(this.state.fileHandle, content);
        this.applySaveSuccess(content, outcome.fileName, 'direct', outcome.handle, true);
        this.toast('success', `已保存：${outcome.fileName}`);
        return true;
      } catch (err) {
        if (!(err instanceof FileOpError && err.code === 'cancelled')) {
          const msg = err instanceof Error ? err.message : '写入失败';
          await this.showMessage('保存失败', `${msg}\n\n编辑内容仍保留，未保存状态未改变。`);
        }
        return false;
      } finally {
        this.fileBusy = false;
        this.set({ busy: false, busyLabel: '' });
      }
    }
    return this.saveWithPicker(content, false);
  }

  async saveProjectAs(): Promise<boolean> {
    if (this.fileBusy) return false;
    if (this.state.screen !== 'editor') return false;
    return this.saveWithPicker(serializeProject(this.state.doc), true);
  }

  private async saveWithPicker(content: string, isSaveAs: boolean): Promise<boolean> {
    this.fileBusy = true;
    this.set({ busy: true, busyLabel: isSaveAs ? '正在另存为…' : '正在保存…' });
    try {
      const base = this.state.projectName.trim() || '未命名工程';
      if (canUseFileSystemAccess()) {
        let outcome: Awaited<ReturnType<typeof saveAsProjectFile>>;
        try {
          outcome = await saveAsProjectFile(base, content);
        } catch (err) {
          if (err instanceof FileOpError && err.code === 'cancelled') {
            this.toast('info', '已取消保存');
            return false;
          }
          const msg = err instanceof Error ? err.message : '写入失败';
          await this.showMessage('保存失败', `${msg}\n\n编辑内容与文件关联保持不变。`);
          return false;
        }
        this.applySaveSuccess(content, outcome.fileName, 'direct', outcome.handle, true);
        this.toast('success', isSaveAs ? `已另存为：${outcome.fileName}` : `已保存：${outcome.fileName}`);
        return true;
      }
      // 下载模式：仅生成副本；必须由用户确认已取得副本后才视作保存完成
      const name = isSaveAs ? `${base} - 副本.grid` : `${base}.grid`;
      let outcome: ReturnType<typeof downloadProjectCopy>;
      try {
        outcome = downloadProjectCopy(name, content);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '无法生成下载文件';
        await this.showMessage('保存失败', `${msg}\n\n编辑内容仍保留。`);
        return false;
      }
      const ok = await this.askConfirmDownload(outcome.fileName, isSaveAs);
      if (!ok) {
        this.toast('info', '未确认已取得副本，工程仍为未保存状态');
        return false;
      }
      this.applySaveSuccess(content, outcome.fileName, 'download', null, isSaveAs);
      this.toast('success', `已请求下载并确认副本：${outcome.fileName}`);
      return true;
    } finally {
      this.fileBusy = false;
      this.set({ busy: false, busyLabel: '' });
    }
  }

  async closeProject(): Promise<boolean> {
    if (this.fileBusy) return false;
    if (this.state.screen !== 'editor') return false;
    const prev = { sessionId: this.state.sessionId, projectId: this.state.projectId };
    const can = await this.confirmLeaveCurrent('关闭工程');
    if (!can) return false;
    this.history.clear();
    this.selAnchor = null;
    this.stroke = null;
    this.markSession = null;
    this.discardProjectDraft(prev.sessionId, prev.projectId);
    this.cancelAutosaveTimers();
    this.state = {
      ...this.state,
      screen: 'start',
      projectId: makeId(),
      projectName: '未命名工程',
      savedBaseline: null,
      fileHandle: null,
      saveMode: null,
      dirty: false,
      tool: 'brush',
      selection: null,
      dragSelection: null,
      pointer: null,
      markHover: null,
      exportOpen: false,
      pickArea: { active: false, rect: null },
      pendingFit: true,
      draftStatus: { state: 'idle' },
      history: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null },
      docRevision: this.state.docRevision + 1,
    };
    this.emit();
    this.toast('info', '已关闭工程');
    return true;
  }

  /** 从本地草稿恢复：作为未手动保存的工程，首次保存重新选择目标 */
  restoreDraft(draft: DraftRecord): boolean {
    let doc: GridDoc;
    try {
      doc = parseProjectFile(draft.content);
    } catch (err) {
      this.toast('error', `草稿无法恢复：${err instanceof Error ? err.message : '内容损坏'}`);
      return false;
    }
    this.history.clear();
    this.cancelAutosaveTimers();
    this.queueDeleteDraft(draft.id);
    this.activeDraftId = null;
    this.latestDraftRevision = ++this.draftRevision;
    this.resetEditorSession(doc, {
      name: draft.projectName || '未命名工程',
      baseline: null,
      handle: null,
      saveMode: null,
    });
    this.toast('success', `已恢复草稿：${draft.projectName || '未命名工程'}`);
    return true;
  }

  async discardDraftRecord(draft: DraftRecord): Promise<void> {
    this.queueDeleteDraft(draft.id);
    await this.writeQueue;
    this.toast('info', `已丢弃草稿：${draft.projectName || '未命名工程'}`);
  }

  /* ---------- 绘制、选区与历史 ---------- */

  private executeCommand(label: string, command: Command): void {
    const result = applyCommand(this.state.doc, command, 'redo');
    this.history.push(makeEntry(label, command));
    this.syncHistoryFlags();
    if (result.selection !== undefined) this.state.selection = result.selection;
    this.commitChange();
  }

  undo(): void {
    if (this.stroke) this.endStroke();
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    const r = this.history.undo(this.state.doc);
    if (!r) return;
    this.syncHistoryFlags();
    this.state.dragSelection = null;
    if (r.result.selection !== undefined) this.state.selection = r.result.selection;
    this.selAnchor = null;
    this.commitChange();
  }

  redo(): void {
    if (this.stroke) this.endStroke();
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    const r = this.history.redo(this.state.doc);
    if (!r) return;
    this.syncHistoryFlags();
    this.state.dragSelection = null;
    if (r.result.selection !== undefined) this.state.selection = r.result.selection;
    this.selAnchor = null;
    this.commitChange();
  }

  setTool(tool: Tool): void {
    if (this.stroke) this.endStroke();
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    if (this.selAnchor) {
      this.selAnchor = null;
      this.state = { ...this.state, dragSelection: null };
    }
    const patch: Partial<EditorState> = { tool };
    if (tool === 'brush' || tool === 'eraser') {
      // 切换笔刷或橡皮时退出选区
      patch.selection = null;
      patch.dragSelection = null;
    }
    // 切换离开标注工具时取消未确认的区域草稿（原标注保持不变）
    if (tool !== 'annotate' && this.state.areaDraft) {
      patch.areaDraft = null;
    }
    // 标记工具：清理悬停预览；当前所选颜色不在调色盘时回退到可用颜色
    patch.markHover = null;
    if (tool === 'mark') {
      const resolved = resolveMarkColorId(this.state.doc, this.state.markColorId);
      if (resolved && resolved !== this.state.markColorId) patch.markColorId = resolved;
    }
    this.set(patch);
  }

  setBrushSize(size: number): void {
    if (size !== 1 && size !== 2 && size !== 3) return;
    this.set({ brushSize: size });
  }

  setColor(colorId: string): void {
    if (!this.state.doc.palette.some((c) => c.id === colorId)) return;
    this.set({ colorId });
  }

  addCustomColor(input: string): { ok: true; id: string; added: boolean } | { ok: false; error: string } {
    const hex = normalizeHex(input);
    if (!hex) return { ok: false, error: '请输入六位 HEX 颜色，例如 #42B883' };
    const existing = findColorByHex(this.state.doc.palette, hex);
    if (existing) {
      this.setColor(existing.id);
      return { ok: true, id: existing.id, added: false };
    }
    const id = makeColorId(this.state.doc.palette, hex);
    this.state.doc.palette.push({ id, hex });
    this.state.doc.legend.push({ colorId: id, label: '', visible: true, markLabel: '', markVisible: true });
    this.state.colorId = id;
    this.commitChange();
    return { ok: true, id, added: true };
  }

  /* ---------- 笔画 ---------- */

  beginStroke(x: number, y: number): void {
    if (this.state.screen !== 'editor') return;
    if (this.state.tool !== 'brush' && this.state.tool !== 'eraser') return;
    if (this.stroke) this.endStroke();
    const value = this.state.tool === 'brush' ? this.state.colorId : null;
    if (value !== null && !this.state.doc.palette.some((c) => c.id === value)) return;
    this.stroke = new StrokeSession(this.state.doc, this.state.brushSize, value);
    this.stroke.strokeTo(x, y);
    this.bumpRender();
  }

  continueStroke(x: number, y: number): void {
    if (!this.stroke) return;
    this.stroke.strokeTo(x, y);
    this.bumpRender();
  }

  /** 结束当前笔画：一次按下至释放为一笔，写入一条历史 */
  endStroke(): void {
    if (!this.stroke) return;
    const cmd = this.stroke.finish();
    this.stroke = null;
    if (cmd && cmd.type === 'cells' && cmd.changes.length > 0) {
      const isErase = cmd.changes.every((c) => c.after === null);
      this.history.push(makeEntry(isErase ? '擦除' : '绘制', cmd));
      this.syncHistoryFlags();
      this.commitChange();
    } else {
      this.emit();
    }
  }

  get isStroking(): boolean {
    return this.stroke !== null;
  }

  /* ---------- 标注：输入、盖印与区域文字（FR-19/20） ---------- */

  setAnnotateMode(mode: AnnotateMode): void {
    if (this.state.annotateMode === mode) return;
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    this.selAnchor = null;
    const patch: Partial<EditorState> = {
      annotateMode: mode,
      selection: null,
      dragSelection: null,
    };
    if (this.state.areaDraft) patch.areaDraft = null;
    this.set(patch);
  }

  setStampInput(raw: string): void {
    const checked = resolveStampInput(raw);
    this.set({
      stampInput: raw,
      stampChar: checked.ok ? checked.char : null,
      stampError: checked.ok ? null : checked.error,
    });
  }

  setAnnotationColorStyle(
    mode: TextColorMode,
    customColor?: string,
  ): { ok: true } | { ok: false; error: string } {
    if (mode === 'custom') {
      const hex = normalizeHex(customColor ?? this.state.annotationCustomColor);
      if (!hex) return { ok: false, error: '请输入六位 HEX 颜色，例如 #FFFFFF' };
      this.set({ annotationColorMode: 'custom', annotationCustomColor: hex });
      return { ok: true };
    }
    this.set({ annotationColorMode: 'auto' });
    return { ok: true };
  }

  beginStampStroke(x: number, y: number): void {
    if (this.state.screen !== 'editor') return;
    if (this.state.tool !== 'annotate' || this.state.annotateMode !== 'cell') return;
    if (this.state.areaDraft) return;
    const char = this.state.stampChar;
    if (!char) return;
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    const value: CellText = {
      text: char,
      colorMode: this.state.annotationColorMode,
      customColor:
        this.state.annotationColorMode === 'custom' ? this.state.annotationCustomColor : null,
    };
    this.stamp = new StampSession(this.state.doc, value);
    this.stamp.strokeTo(x, y);
    this.bumpRender();
  }

  continueStampStroke(x: number, y: number): void {
    if (!this.stamp) return;
    this.stamp.strokeTo(x, y);
    this.bumpRender();
  }

  /** 结束本次连续盖印：一次按下至释放占一条历史；无实际变化不写历史 */
  endStampStroke(): void {
    if (!this.stamp) return;
    const cmd = this.stamp.finish();
    this.stamp = null;
    if (cmd && cmd.type === 'cellTexts' && cmd.changes.length > 0) {
      this.history.push(makeEntry('标注盖印', cmd));
      this.syncHistoryFlags();
      this.commitChange();
    } else {
      this.emit();
    }
  }

  get isStamping(): boolean {
    return this.stamp !== null;
  }

  /* ---------- 标记：交叉点实心圆点 ---------- */

  setMarkColor(colorId: string): void {
    if (!this.state.doc.palette.some((c) => c.id === colorId)) return;
    this.set({ markColorId: colorId });
  }

  /** 悬停的最近交叉点（仅用于预览，不写入文档） */
  setMarkHover(pos: { x: number; y: number } | null): void {
    const cur = this.state.markHover;
    if (cur === null && pos === null) return;
    if (cur && pos && cur.x === pos.x && cur.y === pos.y) return;
    this.set({ markHover: pos });
  }

  beginMarkStroke(x: number, y: number): void {
    if (this.state.screen !== 'editor') return;
    if (this.state.tool !== 'mark') return;
    if (this.markSession) this.endMarkStroke();
    const colorId = resolveMarkColorId(this.state.doc, this.state.markColorId);
    if (!colorId) return;
    if (getMark(this.state.doc, x, y) === null && this.state.doc.marks.size >= MAX_MARKS) {
      this.toast('error', `标记数量已达上限（${MAX_MARKS.toLocaleString()}）`);
      return;
    }
    this.markSession = new MarkSession(this.state.doc, colorId);
    this.markSession.strokeTo(x, y);
    this.bumpRender();
  }

  continueMarkStroke(x: number, y: number): void {
    if (!this.markSession) return;
    this.markSession.strokeTo(x, y);
    this.bumpRender();
  }

  /** 结束本次连续标记：一次按下至释放占一条历史；无实际变化不写历史 */
  endMarkStroke(): void {
    if (!this.markSession) return;
    const session = this.markSession;
    const cmd = session.finish();
    this.markSession = null;
    if (cmd && cmd.type === 'marks' && cmd.changes.length > 0) {
      this.history.push(makeEntry('放置标记', cmd));
      this.syncHistoryFlags();
      this.commitChange();
    } else {
      this.emit();
    }
    if (session.limitReached) {
      this.toast('error', `标记数量已达上限（${MAX_MARKS.toLocaleString()}），部分标记未放置`);
    }
  }

  get isMarking(): boolean {
    return this.markSession !== null;
  }

  /** 删除指定交叉点上的标记（仅在标记工具下有效）。返回是否删除成功 */
  deleteMark(x: number, y: number): boolean {
    if (this.state.tool !== 'mark') return false;
    if (this.markSession) this.endMarkStroke();
    if (getMark(this.state.doc, x, y) === null) return false;
    const cmd = planDeleteMark(this.state.doc, x, y);
    if (!cmd) return false;
    this.executeCommand('删除标记', cmd);
    return true;
  }

  /* ---------- 区域文字草稿 ---------- */

  beginAreaDraftFromSelection(): { ok: true } | { ok: false; error: string } {
    const sel = this.state.selection;
    if (!sel) return { ok: false, error: '请先在画布上框选一个有效矩形区域' };
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    this.selAnchor = null;
    const draft: AreaDraft = {
      id: null,
      rect: { ...sel },
      text: '',
      colorMode: this.state.annotationColorMode,
      customColor: this.state.annotationCustomColor,
    };
    this.set({ areaDraft: draft, selection: null, dragSelection: null });
    return { ok: true };
  }

  beginEditArea(areaId: string): boolean {
    const area = findAreaById(this.state.doc, areaId);
    if (!area) return false;
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    this.selAnchor = null;
    const draft: AreaDraft = {
      id: area.id,
      rect: { x: area.x, y: area.y, width: area.width, height: area.height },
      text: area.text,
      colorMode: area.colorMode,
      customColor: area.customColor ?? this.state.annotationCustomColor,
    };
    this.set({ areaDraft: draft, selection: null, dragSelection: null });
    return true;
  }

  updateAreaDraft(patch: Partial<Pick<AreaDraft, 'text' | 'colorMode' | 'customColor'>>): void {
    if (!this.state.areaDraft) return;
    this.set({ areaDraft: { ...this.state.areaDraft, ...patch } });
  }

  cancelAreaDraft(): void {
    if (!this.state.areaDraft) return;
    this.set({ areaDraft: null, selection: null, dragSelection: null });
  }

  confirmAreaDraft(
    measurer: TextMeasurer,
  ): { ok: true; unchanged?: boolean } | { ok: false; error: string } {
    const draft = this.state.areaDraft;
    if (!draft) return { ok: false, error: '当前没有待确认的区域标注' };
    if (draft.colorMode === 'custom' && !normalizeHex(draft.customColor)) {
      return { ok: false, error: '自定义字体颜色无效，请输入六位 HEX 颜色' };
    }
    const conflict = areaConflict(this.state.doc, draft.rect, draft.id);
    if (conflict) {
      return {
        ok: false,
        error:
          conflict.kind === 'area'
            ? '区域与已有区域标注重叠：请调整选区或取消'
            : `区域覆盖了单格标注 (${conflict.x}, ${conflict.y})：请调整选区或取消`,
      };
    }
    const lay = layoutAreaText(draft.text, draft.rect.width, draft.rect.height, measurer);
    if (!lay.ok) return { ok: false, error: lay.message };
    const customColor = draft.colorMode === 'custom' ? normalizeHex(draft.customColor) : null;
    const after: AreaAnnotation = {
      id: draft.id ?? makeAreaId(this.state.doc),
      x: draft.rect.x,
      y: draft.rect.y,
      width: draft.rect.width,
      height: draft.rect.height,
      text: draft.text,
      colorMode: draft.colorMode,
      customColor,
    };
    if (draft.id !== null) {
      const before = findAreaById(this.state.doc, draft.id);
      if (!before) return { ok: false, error: '正在编辑的标注已不存在' };
      const cmd = planAreaUpdate(this.state.doc, draft.id, after);
      this.set({ areaDraft: null, selection: null, dragSelection: null });
      if (!cmd) return { ok: true, unchanged: true };
      this.executeCommand('编辑区域标注', cmd);
      this.toast('success', '已更新区域标注');
      return { ok: true };
    }
    if (this.state.doc.areas.length >= MAX_AREAS) {
      return { ok: false, error: `区域标注数量已达上限（${MAX_AREAS}）` };
    }
    const cmd = planAreaCreate(after);
    if (!cmd) return { ok: false, error: '无法创建区域标注' };
    this.set({ areaDraft: null, selection: null, dragSelection: null });
    this.executeCommand('添加区域标注', cmd);
    this.toast('success', `已添加区域标注（${after.width} × ${after.height}）`);
    return { ok: true };
  }

  /** 删除命中的标注（区域任一格或单格）。返回是否删除成功 */
  deleteAnnotation(hit: AnnotationHit): boolean {
    if (this.state.tool !== 'annotate') return false;
    if (this.state.areaDraft) return false;
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    if (hit.kind === 'area') {
      if (!findAreaById(this.state.doc, hit.id)) return false;
    } else if (!this.state.doc.cellTexts.has(keyOf(hit.x, hit.y))) {
      return false;
    }
    const cmd = planDeleteAnnotation(this.state.doc, hit);
    if (!cmd) return false;
    this.executeCommand(hit.kind === 'area' ? '删除区域标注' : '删除单格标注', cmd);
    return true;
  }

  // __ANNOT_PART2__

  /* ---------- 选区与批量操作 ---------- */

  private clampSelPoint(x: number, y: number): [number, number] {
    const doc = this.state.doc;
    if (doc.mode === 'infinite') return [x, y];
    return [
      Math.min(doc.width - 1, Math.max(0, x)),
      Math.min(doc.height - 1, Math.max(0, y)),
    ];
  }

  beginSelect(x: number, y: number): void {
    if (this.stroke) this.endStroke();
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    const annotateAreaDrag =
      this.state.tool === 'annotate' &&
      this.state.annotateMode === 'area' &&
      this.state.areaDraft === null;
    if (this.state.tool !== 'select' && !annotateAreaDrag) return;
    const [px, py] = this.clampSelPoint(x, y);
    this.selAnchor = [px, py];
    const rect = clampRectToDoc(this.state.doc, normalizeRect(px, py, px, py));
    this.set({ selection: null, dragSelection: rect });
  }

  moveSelect(x: number, y: number): void {
    if (!this.selAnchor) return;
    const [px, py] = this.clampSelPoint(x, y);
    const rect = clampRectToDoc(
      this.state.doc,
      normalizeRect(this.selAnchor[0], this.selAnchor[1], px, py),
    );
    if (!rectsEqual(rect, this.state.dragSelection)) this.set({ dragSelection: rect });
  }

  endSelect(): void {
    if (!this.selAnchor) return;
    this.selAnchor = null;
    const rect = this.state.dragSelection ?? this.state.selection;
    this.set({ selection: rect, dragSelection: null });
  }

  cancelSelection(): void {
    this.selAnchor = null;
    if (this.state.selection !== null || this.state.dragSelection !== null) {
      this.set({ selection: null, dragSelection: null });
    }
  }

  fillSelection(): void {
    const sel = this.state.selection;
    if (!sel) {
      this.toast('info', '请先用选区工具框选区域');
      return;
    }
    const res = planFillRect(this.state.doc, sel, this.state.colorId);
    if (!res.ok) {
      this.toast('error', res.error);
      return;
    }
    if (!res.command) {
      this.toast('info', '选区已是当前颜色，无变化');
      return;
    }
    this.executeCommand('填充选区', res.command);
    this.toast('success', `已填充选区（${sel.width} × ${sel.height}）`);
  }

  clearSelection(): void {
    const sel = this.state.selection;
    if (!sel) {
      this.toast('info', '请先用选区工具框选区域');
      return;
    }
    const res = planClearRect(this.state.doc, sel);
    if (!res.ok) {
      this.toast('error', res.error);
      return;
    }
    if (!res.command) {
      this.toast('info', '选区内没有可清空的内容');
      return;
    }
    this.executeCommand('清空选区', res.command);
    this.toast('success', '已清空选区');
  }

  /** Delete 键：无选区时不做任何修改，绝不清空整图 */
  deleteSelection(): void {
    if (!this.state.selection) return;
    this.clearSelection();
  }

  /* ---------- 颜色替换 ---------- */

  getReplaceRange(scope: 'selection' | 'whole'): Rect | null {
    const doc = this.state.doc;
    if (scope === 'selection') return this.state.selection;
    if (doc.mode === 'fixed') return { x: 0, y: 0, width: doc.width, height: doc.height };
    return computeBounds(doc);
  }

  previewReplaceCount(sourceId: string, scope: 'selection' | 'whole'): number {
    const range = this.getReplaceRange(scope);
    if (!range) return 0;
    return countColorInRange(this.state.doc, sourceId, range);
  }

  replaceColor(
    sourceId: string,
    targetId: string,
    scope: 'selection' | 'whole',
  ): { ok: true; count: number } | { ok: false; error: string } {
    if (scope === 'selection' && !this.state.selection) {
      return { ok: false, error: '请先框选区域，或切换为全图替换' };
    }
    const range = this.getReplaceRange(scope);
    if (!range) return { ok: false, error: '没有可替换的有色格' };
    const res = planReplaceColor(this.state.doc, range, sourceId, targetId);
    if (!res.ok) return { ok: false, error: res.error };
    if (!res.command) return { ok: true, count: 0 };
    const count = countCommandCells(res.command);
    this.executeCommand('颜色替换', res.command);
    return { ok: true, count };
  }

  /* ---------- 扩展图纸 ---------- */

  extendCanvas(
    deltas: ExtendDeltas,
  ): { ok: true; newWidth: number; newHeight: number } | { ok: false; error: string } {
    if (this.stroke) this.endStroke();
    if (this.stamp) this.endStampStroke();
    if (this.markSession) this.endMarkStroke();
    if (this.state.areaDraft) return { ok: false, error: '请先确认或取消当前区域标注输入' };
    const check = validateExtend(this.state.doc, deltas);
    if (!check.ok) return { ok: false, error: check.error };
    const plan = planExtend(this.state.doc, this.state.selection, deltas);
    if (!plan.ok) return { ok: false, error: plan.error };
    if (!plan.command) return { ok: false, error: '没有可执行的扩展' };
    this.executeCommand('扩展图纸', plan.command);
    // 完整图纸范围随尺寸扩大：重新适配窗口
    this.fitView();
    return { ok: true, newWidth: check.preview.newWidth, newHeight: check.preview.newHeight };
  }

  /* ---------- 辅助线与指针 ---------- */

  toggleGuideH(): void {
    this.set({ showGuideH: !this.state.showGuideH });
  }

  toggleGuideV(): void {
    this.set({ showGuideV: !this.state.showGuideV });
  }

  setPointer(p: { x: number; y: number } | null): void {
    const cur = this.state.pointer;
    if (cur === null && p === null) return;
    if (cur && p && cur.x === p.x && cur.y === p.y) return;
    this.set({ pointer: p });
  }

  /* ---------- 视图：缩放、平移、适配、居中 ---------- */

  setViewport(width: number, height: number): void {
    const same = this.state.viewport.width === width && this.state.viewport.height === height;
    if (same && !this.state.pendingFit) return;
    this.state = { ...this.state, viewport: { width, height } };
    if (this.state.pendingFit) {
      this.state = { ...this.state, pendingFit: false };
      this.fitViewInternal();
      return;
    }
    this.emit();
  }

  private fitViewInternal(): void {
    const { width: vw, height: vh } = this.state.viewport;
    if (vw <= 0 || vh <= 0) return;
    const doc = this.state.doc;
    if (doc.mode === 'fixed') {
      const padding = 48;
      const zoom = Math.min(
        (vw - padding) / (doc.width * BASE_CELL),
        (vh - padding) / (doc.height * BASE_CELL),
      );
      const z = Math.max(FIT_MIN_ZOOM, Math.min(FIT_MAX_ZOOM, zoom));
      const cell = BASE_CELL * z;
      this.state = {
        ...this.state,
        pendingFit: false,
        view: {
          zoom: z,
          offsetX: (vw - doc.width * cell) / 2,
          offsetY: (vh - doc.height * cell) / 2,
        },
      };
    } else {
      const z = 1;
      const cell = BASE_CELL * z;
      this.state = {
        ...this.state,
        pendingFit: false,
        view: { zoom: z, offsetX: vw / 2 - cell / 2, offsetY: vh / 2 - cell / 2 },
      };
    }
    this.emit();
  }

  /** 固定图纸适配窗口（超大图允许低于 10%）；无限图纸回到 100% 并使原点居中 */
  fitView(): void {
    this.fitViewInternal();
  }

  /** 回到中心：固定图纸回到几何中心，无限图纸回到原点格 */
  centerView(): void {
    const { width: vw, height: vh } = this.state.viewport;
    if (vw <= 0 || vh <= 0) return;
    const { zoom } = this.state.view;
    const cell = BASE_CELL * zoom;
    const doc = this.state.doc;
    if (doc.mode === 'fixed') {
      this.set({
        view: { zoom, offsetX: vw / 2 - (doc.width * cell) / 2, offsetY: vh / 2 - (doc.height * cell) / 2 },
      });
    } else {
      this.set({ view: { zoom, offsetX: vw / 2 - cell / 2, offsetY: vh / 2 - cell / 2 } });
    }
  }

  private zoomAt(newZoom: number, sx: number, sy: number): void {
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, newZoom));
    const cur = this.state.view;
    const cellOld = BASE_CELL * cur.zoom;
    const cellNew = BASE_CELL * z;
    const gx = (sx - cur.offsetX) / cellOld;
    const gy = (sy - cur.offsetY) / cellOld;
    this.set({ view: { zoom: z, offsetX: sx - gx * cellNew, offsetY: sy - gy * cellNew } });
  }

  zoomBy(factor: number): void {
    const { width: vw, height: vh } = this.state.viewport;
    this.zoomAt(this.state.view.zoom * factor, vw / 2, vh / 2);
  }

  zoomIn(): void {
    this.zoomBy(1.25);
  }

  zoomOut(): void {
    this.zoomBy(1 / 1.25);
  }

  /** 以画布内某点（相对画布容器左上角）为锚点缩放 */
  zoomAtPoint(factor: number, sx: number, sy: number): void {
    this.zoomAt(this.state.view.zoom * factor, sx, sy);
  }

  resetZoom(): void {
    const { width: vw, height: vh } = this.state.viewport;
    this.zoomAt(1, vw / 2, vh / 2);
  }

  setPan(offsetX: number, offsetY: number): void {
    this.set({ view: { ...this.state.view, offsetX, offsetY } });
  }

  panBy(dx: number, dy: number): void {
    this.set({
      view: { ...this.state.view, offsetX: this.state.view.offsetX + dx, offsetY: this.state.view.offsetY + dy },
    });
  }

  /* ---------- 导出面板与持久设置 ---------- */

  openExportPanel(): void {
    if (this.state.screen !== 'editor') return;
    this.set({ exportOpen: true });
  }

  closeExportPanel(): void {
    if (!this.state.exportOpen) return;
    this.set({ exportOpen: false });
  }

  setExporting(exporting: boolean): void {
    if (this.state.exporting === exporting) return;
    this.set({ exporting });
  }

  /** 更新导出设置并持久化（不修改任何格子） */
  updateExport(patch: Partial<ExportSettings>): void {
    const doc = this.state.doc;
    const cur = doc.export;
    const next: ExportSettings = { ...cur, ...patch };
    if (patch.area !== undefined) {
      const normalized = normalizeAreaForDoc(doc, patch.area);
      if (!normalized) return;
      next.area = normalized;
    }
    if (next.radius > next.cellSize / 2) next.radius = Math.floor(next.cellSize / 2);
    doc.export = next;
    this.commitChange();
  }

  setExportArea(area: ExportArea): boolean {
    const normalized = normalizeAreaForDoc(this.state.doc, area);
    if (!normalized) return false;
    this.state.doc.export = { ...this.state.doc.export, area: normalized };
    this.commitChange();
    return true;
  }

  /* ---------- 图例编辑（持久化，不进绘图历史） ---------- */

  updateLegendLabel(colorId: string, label: string): void {
    const entry = this.state.doc.legend.find((l) => l.colorId === colorId);
    if (!entry || entry.label === label) return;
    entry.label = label;
    this.commitChange();
  }

  toggleLegendVisible(colorId: string): void {
    const entry = this.state.doc.legend.find((l) => l.colorId === colorId);
    if (!entry) return;
    entry.visible = !entry.visible;
    this.commitChange();
  }

  /** 标记图例说明（仅用于导出时的交叉点图例；留空不输出） */
  updateMarkLegendLabel(colorId: string, label: string): void {
    const entry = this.state.doc.legend.find((l) => l.colorId === colorId);
    if (!entry || entry.markLabel === label) return;
    entry.markLabel = label;
    this.commitChange();
  }

  toggleMarkLegendVisible(colorId: string): void {
    const entry = this.state.doc.legend.find((l) => l.colorId === colorId);
    if (!entry) return;
    entry.markVisible = !entry.markVisible;
    this.commitChange();
  }

  moveLegend(colorId: string, dir: -1 | 1): void {
    const legend = this.state.doc.legend;
    const idx = legend.findIndex((l) => l.colorId === colorId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= legend.length) return;
    const tmp = legend[idx];
    legend[idx] = legend[target];
    legend[target] = tmp;
    this.commitChange();
  }

  /** 图例排序：使某颜色在数组中前移/后移一位 */
  moveLegendAt(index: number, dir: -1 | 1): void {
    const legend = this.state.doc.legend;
    const target = index + dir;
    if (index < 0 || index >= legend.length || target < 0 || target >= legend.length) return;
    const tmp = legend[index];
    legend[index] = legend[target];
    legend[target] = tmp;
    this.commitChange();
  }

  /* ---------- 自定义导出范围框选 ---------- */

  beginPickArea(): void {
    if (this.state.screen !== 'editor') return;
    this.set({ exportOpen: false, pickArea: { active: true, rect: null } });
  }

  setPickRect(rect: Rect | null): void {
    if (!this.state.pickArea.active) return;
    if (rectsEqual(this.state.pickArea.rect, rect)) return;
    this.set({ pickArea: { active: true, rect } });
  }

  confirmPickArea(): boolean {
    const rect = this.state.pickArea.rect;
    if (!rect) {
      this.toast('error', '请先在画布上拖动框选导出范围');
      return false;
    }
    const area: ExportArea = { mode: 'custom', x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    const ok = this.setExportArea(area);
    if (!ok) {
      this.toast('error', '所选范围无效');
      return false;
    }
    this.set({ pickArea: { active: false, rect: null }, exportOpen: true });
    this.toast('success', `已设置自定义导出范围：${rect.width} × ${rect.height}`);
    return true;
  }

  cancelPickArea(): void {
    if (!this.state.pickArea.active) return;
    this.set({ pickArea: { active: false, rect: null }, exportOpen: true });
  }
}

function countCommandCells(command: Command): number {
  if (command.type === 'cells') return command.changes.length;
  if (command.type === 'composite') {
    return command.commands.reduce((n, c) => n + countCommandCells(c), 0);
  }
  return 0;
}

/** 规范化导出范围：固定模式自定义范围裁剪到图纸内；无限模式拒绝 full */
export function normalizeAreaForDoc(doc: GridDoc, area: ExportArea): ExportArea | null {
  if (area.mode === 'full') return doc.mode === 'fixed' ? { mode: 'full' } : null;
  if (area.mode === 'bounds') return { mode: 'bounds' };
  if (
    !Number.isSafeInteger(area.x) ||
    !Number.isSafeInteger(area.y) ||
    !Number.isSafeInteger(area.width) ||
    !Number.isSafeInteger(area.height) ||
    area.width < 1 ||
    area.height < 1
  ) {
    return null;
  }
  if (doc.mode === 'fixed') {
    const x0 = Math.max(0, area.x);
    const y0 = Math.max(0, area.y);
    const x1 = Math.min(doc.width, area.x + area.width);
    const y1 = Math.min(doc.height, area.y + area.height);
    if (x1 <= x0 || y1 <= y0) return null;
    return { mode: 'custom', x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
  return { mode: 'custom', x: area.x, y: area.y, width: area.width, height: area.height };
}

export const store = new EditorStore();

