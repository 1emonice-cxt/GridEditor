import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './Toasts.module.css';

export default function Toasts(): JSX.Element | null {
  const toasts = useEditor((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className={styles.stack} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${styles[t.kind]}`} data-testid="toast">
          <span className={styles.icon} aria-hidden="true">
            {t.kind === 'success' ? (
              <CheckCircle2 size={16} />
            ) : t.kind === 'error' ? (
              <AlertCircle size={16} />
            ) : (
              <Info size={16} />
            )}
          </span>
          <span className={styles.message}>{t.message}</span>
          <button
            type="button"
            className={styles.close}
            aria-label="关闭提示"
            title="关闭提示"
            onClick={() => store.dismissToast(t.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
