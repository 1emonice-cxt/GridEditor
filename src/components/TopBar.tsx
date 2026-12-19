import { Copy, Download, FilePlus, FolderOpen, LayoutGrid, PanelRight, Redo2, Save, Undo2, X } from 'lucide-react';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './Editor.module.css';

interface Props {
  rightOpen: boolean;
  onToggleRight: () => void;
}

export default function TopBar({ rightOpen, onToggleRight }: Props): JSX.Element {
  const name = useEditor((s) => s.projectName);
  const dirty = useEditor((s) => s.dirty);
  const busy = useEditor((s) => s.busy);
  const busyLabel = useEditor((s) => s.busyLabel);
  const canUndo = useEditor((s) => s.history.canUndo);
  const canRedo = useEditor((s) => s.history.canRedo);
  const undoLabel = useEditor((s) => s.history.undoLabel);
  const redoLabel = useEditor((s) => s.history.redoLabel);
  const saveMode = useEditor((s) => s.saveMode);

  return (
    <header className={styles.topBar}>
      <div className={styles.brandMark} aria-hidden="true">
        <LayoutGrid size={17} strokeWidth={2.4} />
      </div>
      <div className={styles.projectMeta}>
        <span className={styles.projectName} data-testid="project-name" title={name}>
          {name}
        </span>
        <span
          className={styles.saveState}
          data-testid="save-state"
          title={
            dirty
              ? '当前内容与上次手动保存版本不同'
              : saveMode === 'download'
                ? '已确认下载副本，与本地文件内容一致'
                : '当前内容与已保存版本一致'
          }
        >
          {dirty ? (
            <>
              <span className={styles.dirtyDot} aria-hidden="true" />
              <span data-testid="dirty-flag">未保存</span>
            </>
          ) : (
            <>
              <span className={styles.savedDot} aria-hidden="true" />
              <span>已保存</span>
            </>
          )}
          {busy && <span> · {busyLabel}</span>}
        </span>
      </div>

      <div className={styles.topGroup}>
        <button
          type="button"
          className="btn btnSm btnGhost"
          title="返回起始页新建图纸（有修改时先询问保存）"
          data-testid="btn-new"
          onClick={() => void store.closeProject()}
        >
          <FilePlus size={15} aria-hidden="true" />
          新建
        </button>
        <button
          type="button"
          className="btn btnSm btnGhost"
          title="打开本地 .grid 工程（Ctrl+O）"
          data-testid="btn-open"
          disabled={busy}
          onClick={() => void store.openProject()}
        >
          <FolderOpen size={15} aria-hidden="true" />
          打开
        </button>
        <button
          type="button"
          className="btn btnSm btnGhost"
          title="保存工程（Ctrl+S）；无法直接写回时下载副本"
          data-testid="btn-save"
          disabled={busy}
          onClick={() => void store.saveProject()}
        >
          <Save size={15} aria-hidden="true" />
          保存
        </button>
        <button
          type="button"
          className="btn btnSm btnGhost"
          title="另存为新文件（Ctrl+Shift+S），保留原文件"
          data-testid="btn-save-as"
          disabled={busy}
          onClick={() => void store.saveProjectAs()}
        >
          <Copy size={15} aria-hidden="true" />
          另存为
        </button>
      </div>

      <div className={styles.divider} aria-hidden="true" />

      <div className={styles.topGroup}>
        <button
          type="button"
          className="iconBtn"
          title={undoLabel ? `撤销：${undoLabel}（Ctrl+Z）` : '撤销（Ctrl+Z）'}
          aria-label="撤销"
          data-testid="btn-undo"
          disabled={!canUndo}
          onClick={() => store.undo()}
        >
          <Undo2 size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="iconBtn"
          title={redoLabel ? `重做：${redoLabel}（Ctrl+Y）` : '重做（Ctrl+Y）'}
          aria-label="重做"
          data-testid="btn-redo"
          disabled={!canRedo}
          onClick={() => store.redo()}
        >
          <Redo2 size={17} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.topSpacer} />

      <button
        type="button"
        className="btn btnSm btnGhost"
        title={rightOpen ? '折叠右侧属性面板' : '展开右侧属性面板'}
        aria-pressed={rightOpen}
        data-testid="btn-toggle-panel"
        onClick={onToggleRight}
      >
        <PanelRight size={15} aria-hidden="true" />
        面板
      </button>
      <button
        type="button"
        className={`btn btnSoft btnSm ${styles.exportBtn}`}
        title="打开导出面板，实时预览并保存 PNG"
        data-testid="btn-export"
        onClick={() => store.openExportPanel()}
      >
        <Download size={15} aria-hidden="true" />
        导出 PNG
      </button>
      <button
        type="button"
        className="iconBtn"
        title="关闭工程，返回起始页（有修改时先询问保存）"
        aria-label="关闭工程"
        data-testid="btn-close-project"
        onClick={() => void store.closeProject()}
      >
        <X size={17} aria-hidden="true" />
      </button>
    </header>
  );
}
