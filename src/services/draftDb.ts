import { openDB, type IDBPDatabase } from 'idb';

/** 一条本地草稿记录：按“会话 + 工程实例”隔离 */
export interface DraftRecord {
  /** id = `${sessionId}:${projectId}` */
  id: string;
  sessionId: string;
  projectId: string;
  projectName: string;
  updatedAt: number;
  /** 每次写入递增；旧修订号不能覆盖新修订号 */
  revision: number;
  /** 规范化工程 JSON 内容 */
  content: string;
  /** 上次手动保存基准（仅作记录，恢复后按未手动保存处理） */
  savedBaseline: string | null;
}

const DB_NAME = 'grid-editor-drafts';
const DB_VERSION = 1;
const STORE = 'drafts';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt');
        }
      },
    }).catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export function makeDraftId(sessionId: string, projectId: string): string {
  return `${sessionId}:${projectId}`;
}

/**
 * 事务内检查现有修订号后再写入：已有更高修订号时放弃，防止旧草稿覆盖新内容。
 * 返回 'written' 或 'stale'。
 */
export async function putDraft(draft: DraftRecord): Promise<'written' | 'stale'> {
  const db = await getDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const existing = (await store.get(draft.id)) as DraftRecord | undefined;
  if (existing && existing.revision >= draft.revision) {
    await tx.done;
    return 'stale';
  }
  await store.put(draft);
  await tx.done;
  return 'written';
}

export async function deleteDraft(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE, id);
}

export async function getDraft(id: string): Promise<DraftRecord | undefined> {
  const db = await getDb();
  return (await db.get(STORE, id)) as DraftRecord | undefined;
}

/** 列出所有可恢复草稿（按更新时间倒序） */
export async function listDrafts(): Promise<DraftRecord[]> {
  const db = await getDb();
  const all = (await db.getAll(STORE)) as DraftRecord[];
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 仅用于测试/隔离：关闭缓存连接 */
export async function resetDraftDbConnection(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      /* ignore */
    }
    dbPromise = null;
  }
}
