import { useCallback, useEffect, useRef, useState } from 'react';
import { clampRectToDoc, normalizeRect } from '../core/geometry';
import { drawEditorCanvas } from '../render/editorCanvas';
import { store, BASE_CELL } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './Editor.module.css';

type DragState =
  | { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'stroke' }
  | { kind: 'select' }
  | { kind: 'pick'; anchor: [number, number] }
  | null;

function isEditableEl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function CanvasView(): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState>(null);
  const spaceRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const [panning, setPanning] = useState(false);

  const tool = useEditor((s) => s.tool);
  const pickActive = useEditor((s) => s.pickArea.active);
  const pickRect = useEditor((s) => s.pickArea.rect);
  const view = useEditor((s) => s.view);
  const docMode = useEditor((s) => s.doc.mode);
  const docW = useEditor((s) => s.doc.width);
  const docH = useEditor((s) => s.doc.height);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const c = canvasRef.current;
      if (c) drawEditorCanvas(c, store.getState());
    });
  }, []);

  // 订阅 store：以 requestAnimationFrame 合并重绘
  useEffect(() => {
    scheduleDraw();
    return store.subscribe(scheduleDraw);
  }, [scheduleDraw]);

  // 容器尺寸与设备像素比
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return undefined;
    const resize = (): void => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;
      const bw = Math.round(w * dpr);
      const bh = Math.round(h * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      store.setViewport(w, h);
      scheduleDraw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [scheduleDraw]);

  // 滚轮以指针位置为中心缩放（非被动监听以阻止页面滚动）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const st = store.getState();
      if (st.screen !== 'editor' || st.pickArea.active) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0015);
      store.zoomAtPoint(factor, sx, sy);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const finalizeGesture = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.kind === 'stroke') store.endStroke();
    else if (drag.kind === 'select') store.endSelect();
    else if (drag.kind === 'pan') setPanning(false);
  }, []);

  // 空格临时平移、失焦结束已绘部分、窗口级指针释放兜底
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return;
      const st = store.getState();
      if (st.screen !== 'editor' || st.exportOpen || st.dialog || isEditableEl(e.target)) return;
      // 不拦截聚焦按钮/链接等交互元素上的空格（保留键盘激活按钮的能力）
      if (e.target instanceof HTMLElement && e.target.closest('button, a, [role="button"], [contenteditable="true"]')) {
        return;
      }
      spaceRef.current = true;
      e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === 'Space') spaceRef.current = false;
    };
    const onBlur = (): void => {
      spaceRef.current = false;
      // 失焦时结束已绘部分；回到画布后不会自动续画
      finalizeGesture();
    };
    const onWinPointerUp = (): void => {
      finalizeGesture();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('pointercancel', onWinPointerUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
    };
  }, [finalizeGesture]);

  const screenToGrid = (sx: number, sy: number): [number, number] => {
    const v = store.getState().view;
    const cell = BASE_CELL * v.zoom;
    return [Math.floor((sx - v.offsetX) / cell), Math.floor((sy - v.offsetY) / cell)];
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const st = store.getState();
    if (st.screen !== 'editor' || st.exportOpen) return;
    if (e.button !== 0 && e.button !== 1) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const isPanGesture = e.button === 1 || (e.button === 0 && (st.tool === 'pan' || spaceRef.current));
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* 某些环境不支持指针捕获 */
    }
    if (isPanGesture) {
      dragRef.current = {
        kind: 'pan',
        startX: sx,
        startY: sy,
        origX: st.view.offsetX,
        origY: st.view.offsetY,
      };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;
    const [gx, gy] = screenToGrid(sx, sy);
    if (st.pickArea.active) {
      const doc = st.doc;
      const anchor: [number, number] =
        doc.mode === 'fixed'
          ? [Math.min(doc.width - 1, Math.max(0, gx)), Math.min(doc.height - 1, Math.max(0, gy))]
          : [gx, gy];
      dragRef.current = { kind: 'pick', anchor };
      store.setPickRect(clampRectToDoc(doc, normalizeRect(anchor[0], anchor[1], anchor[0], anchor[1])));
      return;
    }
    if (st.tool === 'brush' || st.tool === 'eraser') {
      dragRef.current = { kind: 'stroke' };
      store.beginStroke(gx, gy);
    } else if (st.tool === 'select') {
      dragRef.current = { kind: 'select' };
      store.beginSelect(gx, gy);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const st = store.getState();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const inside = sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height;
    const drag = dragRef.current;
    if (drag?.kind === 'pan') {
      store.setPan(drag.origX + (sx - drag.startX), drag.origY + (sy - drag.startY));
      return;
    }
    if (!inside) {
      store.setPointer(null);
      return;
    }
    const [gx, gy] = screenToGrid(sx, sy);
    store.setPointer({ x: gx, y: gy });
    if (drag?.kind === 'stroke') {
      store.continueStroke(gx, gy);
    } else if (drag?.kind === 'select') {
      store.moveSelect(gx, gy);
    } else if (drag?.kind === 'pick') {
      const doc = st.doc;
      const px = doc.mode === 'fixed' ? Math.min(doc.width - 1, Math.max(0, gx)) : gx;
      const py = doc.mode === 'fixed' ? Math.min(doc.height - 1, Math.max(0, gy)) : gy;
      store.setPickRect(clampRectToDoc(doc, normalizeRect(drag.anchor[0], drag.anchor[1], px, py)));
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    finalizeGesture();
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    finalizeGesture();
  };

  const onLostPointerCapture = (): void => {
    finalizeGesture();
  };

  const onPointerLeave = (): void => {
    if (!dragRef.current) store.setPointer(null);
  };

  const cursorClass = panning
    ? styles.cursorPanning
    : pickActive
      ? styles.cursorSelect
      : tool === 'pan'
        ? styles.cursorPan
        : tool === 'eraser'
          ? styles.cursorEraser
          : tool === 'select'
            ? styles.cursorSelect
            : styles.cursorBrush;

  let hintText = '左键点击或拖动绘制 · 滚轮缩放 · 空格+左键平移';
  if (pickActive) hintText = '拖动框选导出范围 · Enter 确认 · Esc 取消';
  else if (tool === 'pan') hintText = '拖动平移视图 · 滚轮缩放 · 中键拖动始终可平移';
  else if (tool === 'select') hintText = '拖动框选（支持反向）· Delete 清空选区 · Esc 取消';

  return (
    <div
      ref={wrapRef}
      className={styles.canvasWrap}
      data-testid="canvas-wrap"
      data-zoom={view.zoom}
      data-offset-x={view.offsetX}
      data-offset-y={view.offsetY}
      data-mode={docMode}
      data-doc-width={docW}
      data-doc-height={docH}
    >
      <canvas
        ref={canvasRef}
        className={`${styles.canvas} ${cursorClass}`}
        data-testid="editor-canvas"
        aria-label="图纸画布"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onLostPointerCapture}
        onPointerLeave={onPointerLeave}
        onContextMenu={(e) => e.preventDefault()}
      />

      {pickActive && (
        <div className={styles.pickBanner} data-testid="pick-banner">
          <span className={styles.pickText}>框选自定义导出范围</span>
          <span className={styles.pickHint}>
            {pickRect ? `${pickRect.width} × ${pickRect.height} 格` : '在画布上拖动框选一个矩形'}
          </span>
          <button
            type="button"
            className="btn btnPrimary btnSm"
            data-testid="pick-confirm"
            disabled={!pickRect}
            onClick={() => store.confirmPickArea()}
          >
            确认范围
          </button>
          <button type="button" className="btn btnSm" data-testid="pick-cancel" onClick={() => store.cancelPickArea()}>
            取消
          </button>
        </div>
      )}

      <div className={styles.hoverHint} aria-hidden="true">{hintText}</div>
    </div>
  );
}
