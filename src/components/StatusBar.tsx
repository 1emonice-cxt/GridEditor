import { Crosshair, Maximize, Minus, Plus } from 'lucide-react';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './Editor.module.css';

function formatClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export default function StatusBar(): JSX.Element {
  const mode = useEditor((s) => s.doc.mode);
  const width = useEditor((s) => s.doc.width);
  const height = useEditor((s) => s.doc.height);
  const pointer = useEditor((s) => s.pointer);
  const selection = useEditor((s) => s.selection);
  const draftStatus = useEditor((s) => s.draftStatus);
  const saveMode = useEditor((s) => s.saveMode);
  const zoom = useEditor((s) => s.view.zoom);

  let coordText = '坐标 —';
  if (pointer) {
    coordText = mode === 'fixed' ? `列 ${pointer.x + 1}，行 ${pointer.y + 1}` : `(${pointer.x}, ${pointer.y})`;
  }

  let draftText = '草稿：空闲';
  if (draftStatus.state === 'saving') draftText = '草稿保存中…';
  else if (draftStatus.state === 'saved') draftText = `草稿已保存 ${formatClock(draftStatus.at)}`;
  else if (draftStatus.state === 'error') draftText = draftStatus.message;

  const saveModeText =
    saveMode === 'direct' ? '授权写回模式' : saveMode === 'download' ? '下载副本模式' : '尚未手动保存';

  return (
    <footer className={styles.statusBar} aria-label="状态栏">
      <span className={styles.statusItem} data-testid="status-size">
        {mode === 'fixed' ? `固定图纸 ${width} × ${height} 格` : '无限画布'}
      </span>
      <span className={styles.statusItem} data-testid="status-coords">{coordText}</span>
      <span className={styles.statusItem} data-testid="status-selection">
        {selection ? `选区 ${selection.width} × ${selection.height}` : '无选区'}
      </span>
      <span className={styles.statusItem} title="工程文件保存方式">{saveModeText}</span>
      <span
        className={`${styles.statusItem} ${draftStatus.state === 'error' ? styles.statusError : ''}`}
        data-testid="status-draft"
        data-draft-state={draftStatus.state}
        title="本地草稿自动保存状态"
      >
        {draftText}
      </span>
      <span className={styles.statusSpacer} />
      <div className={styles.zoomGroup} role="group" aria-label="视图缩放与定位">
        <button
          type="button"
          className={styles.statusBtn}
          title="缩小（滚轮亦可）"
          aria-label="缩小"
          data-testid="zoom-out"
          onClick={() => store.zoomOut()}
        >
          <Minus size={13} aria-hidden="true" />
        </button>
        <span className={styles.zoomReadoutInline} data-testid="zoom-display" title="当前缩放比例">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className={styles.statusBtn}
          title="放大（滚轮亦可）"
          aria-label="放大"
          data-testid="zoom-in"
          onClick={() => store.zoomIn()}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
        <span className={styles.statusDivider} aria-hidden="true" />
        <button
          type="button"
          className={styles.statusTextBtn}
          title="恢复 100% 缩放（以视图中心为锚点）"
          data-testid="zoom-reset"
          onClick={() => store.resetZoom()}
        >
          100%
        </button>
        <button
          type="button"
          className={styles.statusTextBtn}
          title="固定图纸适配窗口；无限图纸回到 100% 视图"
          data-testid="zoom-fit"
          onClick={() => store.fitView()}
        >
          <Maximize size={12} aria-hidden="true" />
          适配
        </button>
        <button
          type="button"
          className={styles.statusTextBtn}
          title="回到中心：固定图纸几何中心 / 无限图纸原点格"
          data-testid="zoom-center"
          onClick={() => store.centerView()}
        >
          <Crosshair size={12} aria-hidden="true" />
          居中
        </button>
      </div>
      <span className={styles.author} data-testid="author-signature-editor" title="程序作者">
        レモン氷
      </span>
    </footer>
  );
}
