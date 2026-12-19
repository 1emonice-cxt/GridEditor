import { useSyncExternalStore } from 'react';
import { store } from './EditorStore';
import type { EditorState } from './state';

/** 订阅编辑器状态的某个切片；selector 应返回原始值或稳定引用 */
export function useEditor<T>(selector: (state: EditorState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}

export { store };
