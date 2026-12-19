import { useEffect, useState } from 'react';
import TopBar from './TopBar';
import LeftToolbar from './LeftToolbar';
import CanvasView from './CanvasView';
import RightPanel from './RightPanel';
import StatusBar from './StatusBar';
import { store } from '../store/EditorStore';
import styles from './Editor.module.css';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function Editor(): JSX.Element {
  const [rightOpen, setRightOpen] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const st = store.getState();
      if (st.screen !== 'editor') return;
      if (st.dialog) return;

      if (st.exportOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          store.closeExportPanel();
        }
        return;
      }

      // 输入文字时不触发画布命令，让输入框使用自身撤销与按键行为
      if (isEditableTarget(e.target)) return;

      if (st.pickArea.active) {
        if (e.key === 'Enter') {
          e.preventDefault();
          store.confirmPickArea();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          store.cancelPickArea();
          return;
        }
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod) {
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          store.undo();
          return;
        }
        if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          store.redo();
          return;
        }
        if (key === 's') {
          e.preventDefault();
          if (e.shiftKey) void store.saveProjectAs();
          else void store.saveProject();
          return;
        }
        if (key === 'o') {
          e.preventDefault();
          void store.openProject();
          return;
        }
        return;
      }
      if (e.altKey) return;

      switch (key) {
        case 'delete':
        case 'backspace':
          if (st.selection) {
            e.preventDefault();
            store.deleteSelection();
          }
          return;
        case 'escape':
          if (st.selection || st.dragSelection) {
            e.preventDefault();
            store.cancelSelection();
          }
          return;
        case 'b':
          store.setTool('brush');
          return;
        case 'e':
          store.setTool('eraser');
          return;
        case 'm':
          store.setTool('select');
          return;
        case 'h':
          store.setTool('pan');
          return;
        case '1':
          store.setBrushSize(1);
          return;
        case '2':
          store.setBrushSize(2);
          return;
        case '3':
          store.setBrushSize(3);
          return;
        default:
          return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={styles.shell}>
      <TopBar rightOpen={rightOpen} onToggleRight={() => setRightOpen((v) => !v)} />
      <div className={styles.middle}>
        <LeftToolbar />
        <div className={styles.center}>
          <CanvasView />
        </div>
        {rightOpen && <RightPanel />}
      </div>
      <StatusBar />
    </div>
  );
}
