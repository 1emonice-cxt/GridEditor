import { useEffect } from 'react';
import { useEditor } from './store/useEditor';
import { store } from './store/EditorStore';
import StartPage from './components/StartPage';
import Editor from './components/Editor';
import ExportPanel from './components/ExportPanel';
import Dialogs from './components/Dialogs';
import Toasts from './components/Toasts';

export default function App(): JSX.Element {
  const screen = useEditor((s) => s.screen);
  const exportOpen = useEditor((s) => s.exportOpen);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      const st = store.getState();
      // 仅在存在未保存修改时使用浏览器原生离开提示（无法自定义文案）
      if (st.screen === 'editor' && st.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const flush = (): void => {
      store.flushDraftNow();
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <>
      {screen === 'start' ? <StartPage /> : <Editor />}
      {screen === 'editor' && exportOpen && <ExportPanel />}
      <Dialogs />
      <Toasts />
    </>
  );
}
