import { useCallback, useEffect, useState } from 'react';
import { Clock, FolderOpen, History, Infinity as InfinityIcon, LayoutGrid, Plus, Trash2 } from 'lucide-react';
import { listDrafts, type DraftRecord } from '../services/draftDb';
import { store } from '../store/EditorStore';
import { MAX_CANVAS_AREA, MAX_CANVAS_DIM } from '../core/types';
import styles from './StartPage.module.css';

function summarizeDraft(content: string): string {
  try {
    const raw = JSON.parse(content) as {
      canvas?: { mode?: string; width?: number; height?: number };
      cells?: unknown[];
    };
    const cells = Array.isArray(raw.cells) ? raw.cells.length : 0;
    if (raw.canvas?.mode === 'infinite') return `无限画布 · ${cells} 个有色格`;
    if (raw.canvas?.mode === 'fixed') return `固定 ${raw.canvas.width} × ${raw.canvas.height} · ${cells} 个有色格`;
  } catch {
    /* 摘要解析失败不影响列表展示 */
  }
  return '本地草稿';
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export default function StartPage(): JSX.Element {
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [draftsError, setDraftsError] = useState<string | null>(null);
  const [draftsLoading, setDraftsLoading] = useState(true);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [busyOpen, setBusyOpen] = useState(false);
  const [busyNew, setBusyNew] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [widthText, setWidthText] = useState('30');
  const [heightText, setHeightText] = useState('30');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refreshDrafts = useCallback(async () => {
    try {
      setDraftsLoading(true);
      const list = await listDrafts();
      setDrafts(list);
      setDraftsError(null);
    } catch {
      setDraftsError('无法读取浏览器本地草稿（IndexedDB 不可用）');
    } finally {
      setDraftsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshDrafts();
  }, [refreshDrafts]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        setModalOpen(false);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, submitting]);

  const handleOpen = async (): Promise<void> => {
    if (busyOpen) return;
    setBusyOpen(true);
    try {
      await store.openProject();
    } finally {
      setBusyOpen(false);
    }
  };

  const handleNewInfinite = async (): Promise<void> => {
    if (busyNew) return;
    setBusyNew(true);
    try {
      const res = await store.newProject('infinite');
      if (!res.ok && res.error !== '已取消新建') store.toast('error', res.error);
    } finally {
      setBusyNew(false);
    }
  };

  const handleCreateFixed = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (submitting) return;
    const wTrim = widthText.trim();
    const hTrim = heightText.trim();
    if (!/^\d+$/.test(wTrim)) {
      setFormError('宽（列数）必须为正整数，例如 30');
      return;
    }
    if (!/^\d+$/.test(hTrim)) {
      setFormError('高（行数）必须为正整数，例如 40');
      return;
    }
    const w = Number(wTrim);
    const h = Number(hTrim);
    if (w < 1 || h < 1) {
      setFormError('宽和高都必须大于 0');
      return;
    }
    if (w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM) {
      setFormError(`宽和高不能超过 ${MAX_CANVAS_DIM}`);
      return;
    }
    if (w * h > MAX_CANVAS_AREA) {
      setFormError('图纸总格数超过上限，请减小尺寸');
      return;
    }
    setSubmitting(true);
    try {
      const res = await store.newProject('fixed', w, h);
      if (res.ok) {
        setModalOpen(false);
        setFormError(null);
      } else if (res.error !== '已取消新建') {
        setFormError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = (d: DraftRecord): void => {
    if (store.restoreDraft(d)) setDrafts((prev) => prev.filter((x) => x.id !== d.id));
  };

  const handleDiscard = async (d: DraftRecord): Promise<void> => {
    const ok = await store.askConfirmDiscardDraft(d.projectName || '未命名工程');
    if (!ok) return;
    await store.discardDraftRecord(d);
    setDrafts((prev) => prev.filter((x) => x.id !== d.id));
  };

  const visibleDrafts = drafts.filter((d) => !dismissed.has(d.id));
  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.logo} aria-hidden="true">
            <LayoutGrid size={28} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className={styles.title}>网格设计图编辑器</h1>
            <p className={styles.subtitle}>
              创建方格图纸、绘制布局，保存可继续编辑的工程，或导出带标题与图例的 PNG 分享。
            </p>
          </div>
        </header>

        <section className={styles.actions} aria-label="开始使用">
          <button
            type="button"
            className={`${styles.actionCard} ${styles.actionPrimary}`}
            data-testid="new-fixed"
            onClick={() => {
              setModalOpen(true);
              setFormError(null);
            }}
          >
            <span className={styles.actionIcon} aria-hidden="true"><Plus size={20} /></span>
            <span className={styles.actionTitle}>新建固定图纸</span>
            <span className={styles.actionDesc}>输入宽 × 高（列 × 行）创建有限尺寸图纸，适合精确布局。</span>
          </button>
          <button
            type="button"
            className={styles.actionCard}
            data-testid="new-infinite"
            disabled={busyNew}
            onClick={() => void handleNewInfinite()}
          >
            <span className={styles.actionIcon} aria-hidden="true"><InfinityIcon size={20} /></span>
            <span className={styles.actionTitle}>新建无限图纸</span>
            <span className={styles.actionDesc}>不限制尺寸，可向四个方向平移绘制，支持负坐标。</span>
          </button>
          <button
            type="button"
            className={styles.actionCard}
            data-testid="open-project"
            disabled={busyOpen}
            onClick={() => void handleOpen()}
          >
            <span className={styles.actionIcon} aria-hidden="true"><FolderOpen size={20} /></span>
            <span className={styles.actionTitle}>{busyOpen ? '正在打开…' : '打开工程'}</span>
            <span className={styles.actionDesc}>读取本地 .grid 工程文件；校验通过后才会切换当前工程。</span>
          </button>
        </section>

        <section className={styles.section} aria-label="可恢复草稿">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>
              <History size={17} aria-hidden="true" />
              可恢复草稿
            </h2>
            <span className="hint">自动保存在本机浏览器，不覆盖手动保存的工程文件</span>
          </div>
          {draftsLoading ? (
            <p className="hint">正在读取本地草稿…</p>
          ) : draftsError ? (
            <p className="errorText">{draftsError}</p>
          ) : visibleDrafts.length === 0 ? (
            <p className="hint">
              暂无可恢复草稿。编辑工程后会自动保存本地草稿，刷新或重新打开页面时可在此恢复。
            </p>
          ) : (
            <div className={styles.draftList}>
              {visibleDrafts.map((d) => (
                <div key={d.id} className={styles.draftItem} data-testid="draft-item">
                  <div className={styles.draftInfo}>
                    <div className={styles.draftName} data-testid="draft-name">{d.projectName || '未命名工程'}</div>
                    <div className={styles.draftMeta}>
                      <Clock size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} aria-hidden="true" />
                      {formatTime(d.updatedAt)} · {summarizeDraft(d.content)}
                    </div>
                  </div>
                  <div className={styles.draftActions}>
                    <button type="button" className="btn btnPrimary btnSm" data-testid="draft-restore" onClick={() => handleRestore(d)}>
                      恢复
                    </button>
                    <button
                      type="button"
                      className="btn btnSm"
                      data-testid="draft-later"
                      onClick={() => setDismissed((prev) => new Set(prev).add(d.id))}
                    >
                      稍后处理
                    </button>
                    <button type="button" className="btn btnDanger btnSm" data-testid="draft-discard" onClick={() => void handleDiscard(d)}>
                      <Trash2 size={14} aria-hidden="true" />
                      丢弃
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <p className={styles.footerHint}>
          所有工程文件、草稿与导出图片均在本机浏览器处理，不会上传到任何服务器。
        </p>
      </div>
      {modalOpen && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalCard} role="dialog" aria-modal="true" aria-labelledby="new-fixed-title" data-testid="new-fixed-dialog">
            <h2 id="new-fixed-title" className={styles.modalTitle}>新建固定图纸</h2>
            <p className={styles.modalDesc}>宽为列数，高为行数，均需为正整数。固定范围外不可着色，后续可向外扩展。</p>
            <form onSubmit={(e) => void handleCreateFixed(e)} noValidate>
              <div className={styles.sizeRow}>
                <label className="field">
                  宽（列数）
                  <input
                    className="input"
                    data-testid="new-fixed-width"
                    inputMode="numeric"
                    value={widthText}
                    autoFocus
                    onChange={(e) => setWidthText(e.target.value)}
                    aria-invalid={formError ? true : undefined}
                  />
                </label>
                <span className={styles.times} aria-hidden="true">×</span>
                <label className="field">
                  高（行数）
                  <input
                    className="input"
                    data-testid="new-fixed-height"
                    inputMode="numeric"
                    value={heightText}
                    onChange={(e) => setHeightText(e.target.value)}
                    aria-invalid={formError ? true : undefined}
                  />
                </label>
              </div>
              {formError && (
                <div className={styles.errorBox} role="alert" data-testid="new-fixed-error">
                  {formError}
                </div>
              )}
              <div className={styles.modalActions}>
                <button
                  type="button"
                  className="btn"
                  disabled={submitting}
                  onClick={() => {
                    setModalOpen(false);
                    setFormError(null);
                  }}
                >
                  取消
                </button>
                <button type="submit" className="btn btnPrimary" disabled={submitting} data-testid="new-fixed-create">
                  {submitting ? '创建中…' : '创建图纸'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className={styles.author} data-testid="author-signature-start" title="程序作者">
        レモン氷
      </div>
    </div>
  );
}
