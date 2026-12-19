import { MAX_FILE_BYTES } from '../core/types';

export type FileOpErrorCode = 'cancelled' | 'permission' | 'write' | 'read';

export class FileOpError extends Error {
  readonly code: FileOpErrorCode;

  constructor(code: FileOpErrorCode, message: string) {
    super(message);
    this.name = 'FileOpError';
    this.code = code;
  }
}

export class SaveCancelledError extends FileOpError {
  constructor() {
    super('cancelled', '已取消操作');
  }
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: Array<{ description?: string; accept: Record<string, string[]> }>;
}

interface OpenFilePickerOptions {
  multiple?: boolean;
  types?: Array<{ description?: string; accept: Record<string, string[]> }>;
}

interface FsWindow {
  showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options?: OpenFilePickerOptions) => Promise<FileSystemFileHandle[]>;
}

const GRID_TYPES = [{ description: '网格设计工程', accept: { 'application/json': ['.grid'] } }];

/**
 * 能力检测（按 API 能力切换，不只看浏览器名）：
 * 同时具备保存与打开选择器才使用 File System Access 授权写回模式。
 * 自动化测试（navigator.webdriver）统一走下载副本 / 文件输入路径。
 */
export function canUseFileSystemAccess(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as FsWindow;
  if (typeof w.showSaveFilePicker !== 'function' || typeof w.showOpenFilePicker !== 'function') {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.webdriver) return false;
  return true;
}

function fsWindow(): FsWindow {
  return window as unknown as FsWindow;
}

export function stripExtension(name: string): string {
  return name.replace(/\.(grid|json)$/i, '');
}

export function ensureGridExtension(name: string): string {
  const trimmed = name.trim().replace(/[\\/:*?"<>|]/g, '_') || '未命名工程';
  return /\.grid$/i.test(trimmed) ? trimmed : `${trimmed}.grid`;
}

export interface OpenResult {
  name: string;
  text: string;
  handle: FileSystemFileHandle | null;
}

/** 打开候选工程文件（先读取，不改变当前工程） */
export async function openProjectFile(): Promise<OpenResult> {
  if (canUseFileSystemAccess()) {
    let handles: FileSystemFileHandle[];
    try {
      handles = await fsWindow().showOpenFilePicker!({ multiple: false, types: GRID_TYPES });
    } catch (err) {
      if (isAbortError(err)) throw new FileOpError('cancelled', '已取消打开');
      throw mapFileError(err, 'read');
    }
    if (!handles || handles.length === 0) throw new FileOpError('cancelled', '已取消打开');
    const handle = handles[0];
    try {
      const file = await handle.getFile();
      if (file.size > MAX_FILE_BYTES) {
        throw new FileOpError('read', '文件过大：超过 32 MiB 上限');
      }
      const text = await file.text();
      return { name: file.name, text, handle };
    } catch (err) {
      if (err instanceof FileOpError) throw err;
      throw mapFileError(err, 'read');
    }
  }
  return openViaInput();
}

function openViaInput(): Promise<OpenResult> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.grid,.json,application/json';
    input.dataset.testid = 'file-open-input';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);

    let settled = false;
    const cleanup = (): void => {
      window.removeEventListener('focus', onFocus);
      setTimeout(() => input.remove(), 0);
    };
    const finishReject = (err: FileOpError): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onFocus = (): void => {
      window.setTimeout(() => {
        if (!settled) finishReject(new FileOpError('cancelled', '已取消打开'));
      }, 600);
    };
    input.addEventListener('cancel', () => finishReject(new FileOpError('cancelled', '已取消打开')));
    window.addEventListener('focus', onFocus, { once: true });
    input.addEventListener(
      'change',
      () => {
        const file = input.files?.[0];
        if (!file) {
          finishReject(new FileOpError('cancelled', '已取消打开'));
          return;
        }
        if (file.size > MAX_FILE_BYTES) {
          finishReject(new FileOpError('read', '文件过大：超过 32 MiB 上限'));
          return;
        }
        file
          .text()
          .then((text) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ name: file.name, text, handle: null });
          })
          .catch((err: unknown) => finishReject(mapFileError(err, 'read')));
      },
      { once: true },
    );
    input.click();
  });
}

function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError';
}

export function mapFileError(err: unknown, fallback: 'read' | 'write'): FileOpError {
  if (err instanceof FileOpError) return err;
  const name = typeof err === 'object' && err !== null ? (err as { name?: string }).name ?? '' : '';
  if (name === 'AbortError') return new FileOpError('cancelled', '已取消操作');
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new FileOpError('permission', '文件权限被拒绝或未授权');
  }
  if (name === 'QuotaExceededError') return new FileOpError('write', '存储空间不足，写入失败');
  if (name === 'NotFoundError') return new FileOpError('read', '找不到文件或所在位置');
  if (name === 'NoModificationAllowedError' || name === 'InvalidStateError') {
    return new FileOpError('write', '文件当前不可写入');
  }
  return new FileOpError(fallback, fallback === 'write' ? '写入文件失败' : '读取文件失败');
}

interface PermissionCapableHandle extends FileSystemFileHandle {
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

/** 检查（并在需要时请求）写权限 */
export async function ensureWritePermission(handle: FileSystemFileHandle): Promise<void> {
  const h = handle as PermissionCapableHandle;
  if (typeof h.queryPermission !== 'function' || typeof h.requestPermission !== 'function') {
    throw new FileOpError('permission', '当前环境不支持写权限检查');
  }
  const current = await h.queryPermission({ mode: 'readwrite' });
  if (current === 'granted') return;
  const requested = await h.requestPermission({ mode: 'readwrite' });
  if (requested !== 'granted') {
    throw new FileOpError('permission', '文件写入权限被拒绝');
  }
}

export async function writeHandle(handle: FileSystemFileHandle, content: string): Promise<void> {
  try {
    await ensureWritePermission(handle);
    const writable = await handle.createWritable();
    try {
      await writable.write(content);
    } finally {
      await writable.close();
    }
  } catch (err) {
    throw mapFileError(err, 'write');
  }
}

/** 通过浏览器下载生成文件副本 */
export function triggerDownload(fileName: string, blobOrText: Blob | string, mime = 'application/json'): void {
  const blob = typeof blobOrText === 'string' ? new Blob([blobOrText], { type: `${mime};charset=utf-8` }) : blobOrText;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export interface SaveOutcome {
  mode: 'direct' | 'download';
  fileName: string;
  handle: FileSystemFileHandle | null;
  /** 下载模式：已请求浏览器下载，但尚未得到用户确认 */
  downloadRequested: boolean;
}

/**
 * 另存为：
 * - 支持授权写回时弹出保存选择器并直接写入；
 * - 否则触发下载副本（不改动原文件，也不声称已覆盖原件）。
 */
export async function saveAsProjectFile(
  suggestedName: string,
  content: string,
  downloadName?: string,
): Promise<SaveOutcome> {
  const gridName = ensureGridExtension(suggestedName);
  if (canUseFileSystemAccess()) {
    let handle: FileSystemFileHandle;
    try {
      handle = await fsWindow().showSaveFilePicker!({ suggestedName: gridName, types: GRID_TYPES });
    } catch (err) {
      if (isAbortError(err)) throw new SaveCancelledError();
      throw mapFileError(err, 'write');
    }
    await writeHandle(handle, content);
    return { mode: 'direct', fileName: handle.name || gridName, handle, downloadRequested: false };
  }
  const finalName = ensureGridExtension(downloadName ?? gridName);
  triggerDownload(finalName, content, 'application/json');
  return { mode: 'download', fileName: finalName, handle: null, downloadRequested: true };
}

/** 保存到已关联文件（直接写回）；权限被拒绝等错误会抛出 FileOpError */
export async function saveToHandle(
  handle: FileSystemFileHandle,
  content: string,
): Promise<SaveOutcome> {
  await writeHandle(handle, content);
  return { mode: 'direct', fileName: handle.name, handle, downloadRequested: false };
}

/** 下载模式再次保存：生成副本并返回结果（需上层让用户确认已取得副本） */
export function downloadProjectCopy(fileName: string, content: string): SaveOutcome {
  const finalName = ensureGridExtension(fileName);
  triggerDownload(finalName, content, 'application/json');
  return { mode: 'download', fileName: finalName, handle: null, downloadRequested: true };
}

