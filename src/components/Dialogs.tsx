import { useEffect } from 'react';
import { useEditor } from '../store/useEditor';
import styles from './Dialogs.module.css';

export default function Dialogs(): JSX.Element | null {
  const dialog = useEditor((s) => s.dialog);
  const projectName = useEditor((s) => s.projectName);

  useEffect(() => {
    if (!dialog) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (dialog.kind === 'unsaved') dialog.resolve('cancel');
      else if (dialog.kind === 'confirm-download') dialog.resolve(false);
      else if (dialog.kind === 'confirm-discard-draft') dialog.resolve(false);
      else dialog.resolve();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog]);

  if (!dialog) return null;

  if (dialog.kind === 'unsaved') {
    return (
      <div className={styles.overlay}>
        <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog-unsaved">
          <h2 id="dialog-title" className={styles.title}>有未保存的修改</h2>
          <p className={styles.message}>
            工程「{projectName}」有尚未保存到文件的修改，即将{dialog.reason}。请选择如何处理这些修改。
          </p>
          <div className={styles.actions}>
            <button type="button" className="btn" data-testid="dialog-cancel" autoFocus onClick={() => dialog.resolve('cancel')}>
              取消
            </button>
            <button type="button" className="btn btnDanger" data-testid="dialog-discard" onClick={() => dialog.resolve('discard')}>
              不保存
            </button>
            <button type="button" className="btn btnPrimary" data-testid="dialog-save" onClick={() => dialog.resolve('save')}>
              保存
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (dialog.kind === 'confirm-download') {
    return (
      <div className={styles.overlay}>
        <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog-confirm-download">
          <h2 id="dialog-title" className={styles.title}>已请求下载，请确认文件已保存</h2>
          <p className={styles.message}>
            {dialog.isSaveAs ? '已请求下载工程副本：' : '已请求下载工程副本：'}
            <strong>{dialog.fileName}</strong>
            {'\n'}
            当前浏览器不支持直接写回本地文件，只能通过下载副本保存。请确认浏览器已把文件保存到你选择的位置；确认后才会把工程标记为已保存。
          </p>
          <div className={styles.actions}>
            <button type="button" className="btn" data-testid="dialog-confirm-download-cancel" autoFocus onClick={() => dialog.resolve(false)}>
              取消（仍为未保存）
            </button>
            <button type="button" className="btn btnPrimary" data-testid="dialog-confirm-download-ok" onClick={() => dialog.resolve(true)}>
              已确认保存副本
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (dialog.kind === 'confirm-discard-draft') {
    return (
      <div className={styles.overlay}>
        <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog-discard-draft">
          <h2 id="dialog-title" className={styles.title}>丢弃草稿？</h2>
          <p className={styles.message}>
            将永久丢弃草稿「{dialog.projectName}」的本地恢复内容，此操作无法撤销，也不会影响其他草稿。
          </p>
          <div className={styles.actions}>
            <button type="button" className="btn" autoFocus onClick={() => dialog.resolve(false)}>
              取消
            </button>
            <button type="button" className="btn btnDanger" data-testid="dialog-discard-draft-ok" onClick={() => dialog.resolve(true)}>
              丢弃草稿
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.overlay}>
      <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog-message">
        <h2 id="dialog-title" className={styles.title}>{dialog.title}</h2>
        <p className={styles.message}>{dialog.message}</p>
        <div className={styles.actions}>
          <button type="button" className="btn btnPrimary" data-testid="dialog-message-ok" autoFocus onClick={() => dialog.resolve()}>
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
