import { useCallback, useEffect, useRef, useState } from 'react';
import { hitAnnotationAt, sameAnnotationHit, type AnnotationHit } from '../core/annotations';
import { clampRectToDoc, normalizeRect } from '../core/geometry';
import { getMark, nearestVertex } from '../core/marks';
import type { Tool } from '../core/types';
import { drawEditorCanvas } from '../render/editorCanvas';
import { store, BASE_CELL } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './Editor.module.css';

/** 右键手势判定阈值：屏幕 CSS 像素（与缩放/DPR 无关） */
const RIGHT_CLICK_THRESHOLD = 5;
const DOUBLE_CLICK_MS = 400;
/** 标记右键删除命中半径下限（屏幕 CSS 像素），保证缩小时也能点中圆点 */
const MARK_HIT_MIN_PX = 7;

type RightDeleteHit =
  | { kind: 'annotation'; hit: AnnotationHit }
  | { kind: 'mark'; x: number; y: number };

type DragState =
  | { kind: 'pan'; pointerId: number; startX: number; startY: number; origX: number; origY: number }
  | {
      kind: 'rightPending';
      pointerId: number;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      toolAtDown: Tool;
      hit: RightDeleteHit | null;
      locked: boolean;
    }
  | { kind: 'stroke'; pointerId: number }
  | { kind: 'stamp'; pointerId: number }
  | { kind: 'mark'; pointerId: number }
  | { kind: 'select'; pointerId: number; purpose: 'select' | 'area' }
  | { kind: 'pick'; pointerId: number; anchor: [number, number] }
  | null;

export default function CanvasView(): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState>(null);
  const lastAreaClickRef = useRef<{ id: string; time: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [panning, setPanning] = useState(false);

  const tool = useEditor((s) => s.tool);
  const annotateMode = useEditor((s) => s.annotateMode);
  const areaDraft = useEditor((s) => s.areaDraft);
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

  const releaseCapture = useCallback((pointerId: number | null): void => {
    const canvas = canvasRef.current;
    if (!canvas || pointerId === null) return;
    if (canvas.hasPointerCapture(pointerId)) {
      try {
        canvas.releasePointerCapture(pointerId);
      } catch {
        /* ignore */
      }
    }
  }, []);

  /** 结束当前手势：右键待判断状态直接取消（不删除）；平移保留已完成位移 */
  const finalizeGesture = useCallback(
    (cancelSelection = false): void => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      releaseCapture('pointerId' in drag ? drag.pointerId : null);
      if (drag.kind === 'stroke') {
        store.endStroke();
      } else if (drag.kind === 'stamp') {
        store.endStampStroke();
      } else if (drag.kind === 'mark') {
        store.endMarkStroke();
      } else if (drag.kind === 'select') {
        if (cancelSelection) {
          store.cancelSelection();
        } else {
          store.endSelect();
          if (drag.purpose === 'area') {
            const st = store.getState();
            if (st.selection) store.beginAreaDraftFromSelection();
          }
        }
      } else if (drag.kind === 'pan' || drag.kind === 'rightPending') {
        setPanning(false);
      }
    },
    [releaseCapture],
  );

  // 失焦、窗口级指针释放兜底、Esc 取消右键待删除状态
  useEffect(() => {
    const onBlur = (): void => {
      lastAreaClickRef.current = null;
      finalizeGesture();
    };
    const onWinPointerUp = (): void => {
      finalizeGesture();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      const drag = dragRef.current;
      if (drag && drag.kind === 'rightPending') {
        releaseCapture(drag.pointerId);
        dragRef.current = null;
        setPanning(false);
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('pointercancel', onWinPointerUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [finalizeGesture, releaseCapture]);

  // 切换工具、标注模式或进入草稿编辑时：取消右键待删除状态并清理捕获
  useEffect(() => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === 'rightPending') {
      releaseCapture(drag.pointerId);
      dragRef.current = null;
      setPanning(false);
    } else if (drag.kind === 'stamp') {
      dragRef.current = null;
      store.endStampStroke();
    } else if (drag.kind === 'mark') {
      dragRef.current = null;
      releaseCapture(drag.pointerId);
      store.endMarkStroke();
    } else if (drag.kind === 'select') {
      dragRef.current = null;
      releaseCapture(drag.pointerId);
      store.cancelSelection();
    }
  }, [tool, annotateMode, areaDraft, releaseCapture]);

  const screenToGrid = (sx: number, sy: number): [number, number] => {
    const v = store.getState().view;
    const cell = BASE_CELL * v.zoom;
    return [Math.floor((sx - v.offsetX) / cell), Math.floor((sy - v.offsetY) / cell)];
  };

  /** 屏幕坐标 → 最近方格交点（四舍五入；用于标记放置与右侧删除命中） */
  const screenToVertex = (sx: number, sy: number): [number, number] => {
    const v = store.getState().view;
    const cell = BASE_CELL * v.zoom;
    return nearestVertex((sx - v.offsetX) / cell, (sy - v.offsetY) / cell);
  };

  /** 标记工具右键命中：指针须靠近已有标记的交叉点（屏幕半径至少 7px） */
  const hitMarkAtScreen = (sx: number, sy: number): { x: number; y: number } | null => {
    const st = store.getState();
    const [vx, vy] = screenToVertex(sx, sy);
    if (getMark(st.doc, vx, vy) === null) return null;
    const cell = BASE_CELL * st.view.zoom;
    const cx = st.view.offsetX + vx * cell;
    const cy = st.view.offsetY + vy * cell;
    const radiusPx = Math.max(cell * 0.5, MARK_HIT_MIN_PX);
    return Math.hypot(sx - cx, sy - cy) <= radiusPx ? { x: vx, y: vy } : null;
  };

  const capturePointer = (pointerId: number): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      canvas.setPointerCapture(pointerId);
    } catch {
      /* 某些环境不支持指针捕获 */
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const st = store.getState();
    if (st.screen !== 'editor' || st.exportOpen) return;
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    // 仅在编辑画布的自定义右键交互范围内阻止浏览器菜单/选中
    e.preventDefault();
    // 同一时间只处理一个手势：多键并按时忽略后续按键，避免误删/误画/提前提交
    if (dragRef.current) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // 右键：统一进入待判断状态；达到阈值才锁定为平移
    if (e.button === 2) {
      let hit: RightDeleteHit | null = null;
      if (st.tool === 'annotate' && !st.areaDraft) {
        const [gx, gy] = screenToGrid(sx, sy);
        const h = hitAnnotationAt(st.doc, gx, gy);
        if (h) hit = { kind: 'annotation', hit: h };
      } else if (st.tool === 'mark') {
        const m = hitMarkAtScreen(sx, sy);
        if (m) hit = { kind: 'mark', x: m.x, y: m.y };
      }
      dragRef.current = {
        kind: 'rightPending',
        pointerId: e.pointerId,
        startX: sx,
        startY: sy,
        origX: st.view.offsetX,
        origY: st.view.offsetY,
        toolAtDown: st.tool,
        hit,
        locked: false,
      };
      capturePointer(e.pointerId);
      return;
    }

    // 中键或平移工具左键：立即平移
    if (e.button === 1 || (e.button === 0 && st.tool === 'pan')) {
      dragRef.current = {
        kind: 'pan',
        pointerId: e.pointerId,
        startX: sx,
        startY: sy,
        origX: st.view.offsetX,
        origY: st.view.offsetY,
      };
      capturePointer(e.pointerId);
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;

    const [gx, gy] = screenToGrid(sx, sy);

    // 自定义导出范围框选
    if (st.pickArea.active) {
      const doc = st.doc;
      const anchor: [number, number] =
        doc.mode === 'fixed'
          ? [Math.min(doc.width - 1, Math.max(0, gx)), Math.min(doc.height - 1, Math.max(0, gy))]
          : [gx, gy];
      dragRef.current = { kind: 'pick', pointerId: e.pointerId, anchor };
      capturePointer(e.pointerId);
      store.setPickRect(clampRectToDoc(doc, normalizeRect(anchor[0], anchor[1], anchor[0], anchor[1])));
      return;
    }

    if (st.tool === 'annotate') {
      // 区域草稿编辑中：左键不盖印、不新建选区（仍可右键拖动平移）
      if (st.areaDraft) return;
      const hit = hitAnnotationAt(st.doc, gx, gy);
      if (st.annotateMode === 'cell') {
        if (hit && hit.kind === 'area') {
          const now = performance.now();
          const last = lastAreaClickRef.current;
          if (last && last.id === hit.id && now - last.time <= DOUBLE_CLICK_MS) {
            lastAreaClickRef.current = null;
            store.beginEditArea(hit.id);
            return;
          }
          lastAreaClickRef.current = { id: hit.id, time: now };
        } else {
          lastAreaClickRef.current = null;
        }
        dragRef.current = { kind: 'stamp', pointerId: e.pointerId };
        capturePointer(e.pointerId);
        store.beginStampStroke(gx, gy);
        return;
      }
      // 区域模式：双击既有区域编辑；单击区域不新建选区
      if (hit && hit.kind === 'area') {
        const now = performance.now();
        const last = lastAreaClickRef.current;
        if (last && last.id === hit.id && now - last.time <= DOUBLE_CLICK_MS) {
          lastAreaClickRef.current = null;
          store.beginEditArea(hit.id);
          return;
        }
        lastAreaClickRef.current = { id: hit.id, time: now };
        return;
      }
      lastAreaClickRef.current = null;
      dragRef.current = { kind: 'select', pointerId: e.pointerId, purpose: 'area' };
      capturePointer(e.pointerId);
      store.beginSelect(gx, gy);
      return;
    }

    if (st.tool === 'mark') {
      const [vx, vy] = screenToVertex(sx, sy);
      dragRef.current = { kind: 'mark', pointerId: e.pointerId };
      capturePointer(e.pointerId);
      store.setMarkHover({ x: vx, y: vy });
      store.beginMarkStroke(vx, vy);
      return;
    }

    if (st.tool === 'brush' || st.tool === 'eraser') {
      dragRef.current = { kind: 'stroke', pointerId: e.pointerId };
      capturePointer(e.pointerId);
      store.beginStroke(gx, gy);
    } else if (st.tool === 'select') {
      dragRef.current = { kind: 'select', pointerId: e.pointerId, purpose: 'select' };
      capturePointer(e.pointerId);
      store.beginSelect(gx, gy);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const st = store.getState();
    const drag = dragRef.current;
    if (drag && drag.pointerId !== e.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const inside = sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height;

    if (drag?.kind === 'pan') {
      store.setPan(drag.origX + (sx - drag.startX), drag.origY + (sy - drag.startY));
      return;
    }
    if (drag?.kind === 'rightPending') {
      if (!drag.locked) {
        const dist = Math.hypot(sx - drag.startX, sy - drag.startY);
        if (dist >= RIGHT_CLICK_THRESHOLD) {
          // 达到阈值：锁定为平移，取消删除候选；即使拖回起点也不再删除
          drag.locked = true;
          setPanning(true);
        }
      }
      if (drag.locked) {
        store.setPan(drag.origX + (sx - drag.startX), drag.origY + (sy - drag.startY));
        store.setPointer(null);
        if (st.markHover) store.setMarkHover(null);
        return;
      }
    }

    if (!inside) {
      store.setPointer(null);
      if (st.markHover) store.setMarkHover(null);
      return;
    }
    const [gx, gy] = screenToGrid(sx, sy);
    store.setPointer({ x: gx, y: gy });
    if (drag?.kind === 'mark') {
      const [vx, vy] = screenToVertex(sx, sy);
      store.setMarkHover({ x: vx, y: vy });
      store.continueMarkStroke(vx, vy);
    } else if (st.tool === 'mark' && !st.pickArea.active && (!drag || drag.kind === 'rightPending')) {
      const [vx, vy] = screenToVertex(sx, sy);
      store.setMarkHover({ x: vx, y: vy });
    } else if (st.markHover) {
      store.setMarkHover(null);
    }
    if (drag?.kind === 'stroke') {
      store.continueStroke(gx, gy);
    } else if (drag?.kind === 'stamp') {
      store.continueStampStroke(gx, gy);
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
    if (!canvas) return;
    const drag = dragRef.current;
    if (drag && drag.pointerId !== e.pointerId) return;
    releaseCapture(e.pointerId);
    if (!drag) return;

    if (drag.kind === 'rightPending') {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const inside = sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height;
      const finalDist = Math.hypot(sx - drag.startX, sy - drag.startY);
      const st = store.getState();
      let deleteAnnotationHit: AnnotationHit | null = null;
      let deleteMarkAt: { x: number; y: number } | null = null;
      if (
        !drag.locked &&
        inside &&
        finalDist < RIGHT_CLICK_THRESHOLD &&
        drag.toolAtDown === st.tool &&
        drag.hit
      ) {
        if (drag.hit.kind === 'annotation') {
          if (st.tool === 'annotate' && !st.areaDraft) {
            const [egx, egy] = screenToGrid(sx, sy);
            const endHit = hitAnnotationAt(st.doc, egx, egy);
            if (sameAnnotationHit(drag.hit.hit, endHit)) deleteAnnotationHit = drag.hit.hit;
          }
        } else if (st.tool === 'mark') {
          const [vx, vy] = screenToVertex(sx, sy);
          if (vx === drag.hit.x && vy === drag.hit.y && getMark(st.doc, vx, vy) !== null) {
            deleteMarkAt = { x: vx, y: vy };
          }
        }
      }
      dragRef.current = null;
      setPanning(false);
      if (deleteAnnotationHit) store.deleteAnnotation(deleteAnnotationHit);
      else if (deleteMarkAt) store.deleteMark(deleteMarkAt.x, deleteMarkAt.y);
      return;
    }
    finalizeGesture();
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (drag && drag.pointerId !== e.pointerId) return;
    releaseCapture(e.pointerId);
    // 指针取消：右键待删除状态直接取消；已完成的平移保留
    finalizeGesture();
  };

  const onLostPointerCapture = (): void => {
    finalizeGesture();
  };

  const onPointerLeave = (): void => {
    if (!dragRef.current) {
      store.setPointer(null);
      store.setMarkHover(null);
    }
  };

  const cursorClass = panning
    ? styles.cursorPanning
    : pickActive
      ? styles.cursorSelect
      : tool === 'pan'
        ? styles.cursorPan
        : tool === 'eraser'
          ? styles.cursorEraser
          : tool === 'select' || tool === 'annotate'
            ? styles.cursorSelect
            : styles.cursorBrush;

  let hintText = '左键点击或拖动绘制 · 右键拖动平移 · 滚轮缩放';
  if (pickActive) hintText = '拖动框选导出范围 · Enter 确认 · Esc 取消';
  else if (tool === 'annotate') {
    hintText = areaDraft
      ? '输入区域文字（右侧面板）· Enter 换行 · Esc 取消 · 右键拖动仍可平移'
      : annotateMode === 'area'
        ? '左键拖出区域 · 双击区域编辑 · 右键单击删除标注 · 右键拖动画布 · 滚轮缩放'
        : '左键盖印标注 · 右键单击删除标注 · 右键拖动画布 · 滚轮缩放';
  } else if (tool === 'pan') {
    hintText = '左键拖动平移视图 · 右键/中键拖动随时可平移 · 滚轮缩放';
  } else if (tool === 'select') {
    hintText = '拖动框选（支持反向）· Delete 清空选区 · Esc 取消 · 右键拖动平移';
  } else if (tool === 'mark') {
    hintText = '左键在方格交叉点放置标记（拖动连续）· 右键单击删除标记 · 右键拖动画布 · 滚轮缩放';
  }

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
      data-tool={tool}
      data-annotate-mode={annotateMode}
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
