import { createDoc } from '../core/doc';
import type { GridDoc, Rect, TextColorMode, Tool } from '../core/types';

export type AnnotateMode = 'cell' | 'area';

export interface AreaDraft {
  /** null 表示新建；否则为正在编辑的区域标注 ID */
  id: string | null;
  rect: Rect;
  text: string;
  colorMode: TextColorMode;
  customColor: string;
}

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
}

export type DraftStatus =
  | { state: 'idle' }
  | { state: 'saving' }
  | { state: 'saved'; at: number }
  | { state: 'error'; message: string };

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export type DialogState =
  | { kind: 'unsaved'; reason: string; resolve: (choice: UnsavedChoice) => void }
  | { kind: 'confirm-download'; fileName: string; isSaveAs: boolean; resolve: (ok: boolean) => void }
  | { kind: 'message'; title: string; message: string; resolve: () => void }
  | { kind: 'confirm-discard-draft'; projectName: string; resolve: (ok: boolean) => void };

export interface ViewState {
  /** 相对 100% 的缩放倍数（1 = 100%） */
  zoom: number;
  /** 网格格 (0,0) 左上角相对画布容器左上角的 CSS 像素偏移 */
  offsetX: number;
  offsetY: number;
}

export interface EditorState {
  screen: 'start' | 'editor';
  sessionId: string;
  projectId: string;
  projectName: string;
  doc: GridDoc;
  /** 上次成功手动保存的内容签名；null 表示尚未手动保存（例如恢复的草稿） */
  savedBaseline: string | null;
  saveMode: 'direct' | 'download' | null;
  fileHandle: FileSystemFileHandle | null;
  /** 文档内容变化时递增，驱动画布重绘与派生计算 */
  docRevision: number;
  dirty: boolean;

  tool: Tool;
  brushSize: 1 | 2 | 3;
  colorId: string;
  selection: Rect | null;
  dragSelection: Rect | null;
  showGuideH: boolean;
  showGuideV: boolean;
  pointer: { x: number; y: number } | null;

  /* ---------- 标注（FR-19/20）临时状态 ---------- */
  annotateMode: AnnotateMode;
  stampInput: string;
  stampChar: string | null;
  stampError: string | null;
  /** 新建标注的默认字体颜色设置（自动/手动） */
  annotationColorMode: TextColorMode;
  annotationCustomColor: string;
  /** 区域文字草稿（新建或编辑中）；null 表示无草稿 */
  areaDraft: AreaDraft | null;

  /* ---------- 标记（交叉点圆点）临时状态 ---------- */
  /** 标记工具当前选择的颜色 ID（取自项目调色盘） */
  markColorId: string;
  /** 标记工具悬停的最近交叉点；null 表示无悬停 */
  markHover: { x: number; y: number } | null;

  view: ViewState;
  viewport: { width: number; height: number };
  /** 下一次视口尺寸更新后执行适配/居中 */
  pendingFit: boolean;

  draftStatus: DraftStatus;
  exportOpen: boolean;
  pickArea: { active: boolean; rect: Rect | null };
  toasts: Toast[];
  dialog: DialogState | null;
  busy: boolean;
  busyLabel: string;
  history: { canUndo: boolean; canRedo: boolean; undoLabel: string | null; redoLabel: string | null };
  exporting: boolean;
}

export function createInitialState(sessionId: string): EditorState {
  const doc = createDoc('fixed', 20, 20);
  return {
    screen: 'start',
    sessionId,
    projectId: makeId(),
    projectName: '未命名工程',
    doc,
    savedBaseline: null,
    saveMode: null,
    fileHandle: null,
    docRevision: 0,
    dirty: false,
    tool: 'brush',
    brushSize: 1,
    colorId: 'green-dark',
    selection: null,
    dragSelection: null,
    showGuideH: false,
    showGuideV: false,
    pointer: null,
    annotateMode: 'cell',
    stampInput: '★',
    stampChar: '★',
    stampError: null,
    annotationColorMode: 'auto',
    annotationCustomColor: '#111111',
    areaDraft: null,
    markColorId: 'red',
    markHover: null,
    view: { zoom: 1, offsetX: 0, offsetY: 0 },
    viewport: { width: 0, height: 0 },
    pendingFit: true,
    draftStatus: { state: 'idle' },
    exportOpen: false,
    pickArea: { active: false, rect: null },
    toasts: [],
    dialog: null,
    busy: false,
    busyLabel: '',
    history: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null },
    exporting: false,
  };
}

export function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
