import { Brush, CircleDot, Eraser, Move, Square, Type } from 'lucide-react';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import type { Tool } from '../core/types';
import styles from './Editor.module.css';

function GuideIcon({ vertical }: { vertical: boolean }): JSX.Element {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="2.5" y="2.5" width="15" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <line
        x1={vertical ? 10 : 3}
        y1={vertical ? 3 : 10}
        x2={vertical ? 10 : 17}
        y2={vertical ? 17 : 10}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeDasharray="2.5 2"
      />
    </svg>
  );
}

const TOOLS: Array<{ id: Tool; label: string; keyHint: string; description: string }> = [
  { id: 'brush', label: '笔刷', keyHint: 'B', description: '笔刷：左键点击或拖动上色' },
  { id: 'eraser', label: '橡皮', keyHint: 'E', description: '橡皮擦：擦除为空白格' },
  { id: 'select', label: '选区', keyHint: 'M', description: '矩形选区：拖动框选，可填充或清空' },
  { id: 'annotate', label: '标注', keyHint: 'T', description: '标注（T）：左键盖印或拖出区域文字 · 右键单击删除标注 · 右键拖动画布' },
  { id: 'mark', label: '标记', keyHint: 'G', description: '标记（G）：左键在方格交叉点放置实心圆点 · 右键单击删除标记 · 右键拖动画布' },
  { id: 'pan', label: '平移', keyHint: 'H', description: '平移工具：左键拖动移动视图 · 右键/中键拖动随时可平移' },
];

export default function LeftToolbar(): JSX.Element {
  const tool = useEditor((s) => s.tool);
  const showGuideH = useEditor((s) => s.showGuideH);
  const showGuideV = useEditor((s) => s.showGuideV);

  const iconFor = (id: Tool): JSX.Element => {
    if (id === 'brush') return <Brush size={19} aria-hidden="true" />;
    if (id === 'eraser') return <Eraser size={19} aria-hidden="true" />;
    if (id === 'select') return <Square size={18} aria-hidden="true" />;
    if (id === 'annotate') return <Type size={19} aria-hidden="true" />;
    if (id === 'mark') return <CircleDot size={19} aria-hidden="true" />;
    return <Move size={19} aria-hidden="true" />;
  };

  return (
    <nav className={styles.leftBar} aria-label="绘图工具">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`${styles.toolBtn} ${tool === t.id ? styles.toolActive : ''}`}
          title={t.description}
          aria-label={t.label}
          aria-pressed={tool === t.id}
          data-testid={`tool-${t.id}`}
          onClick={() => store.setTool(t.id)}
        >
          {iconFor(t.id)}
          <span className={styles.toolKey} aria-hidden="true">{t.keyHint}</span>
        </button>
      ))}
      <div className={styles.leftDivider} aria-hidden="true" />
      <button
        type="button"
        className={`${styles.guideBtn} ${showGuideH ? styles.guideActive : ''}`}
        title="水平中心辅助线（不写入图纸和 PNG）"
        aria-label="水平中心辅助线"
        aria-pressed={showGuideH}
        data-testid="guide-h"
        onClick={() => store.toggleGuideH()}
      >
        <GuideIcon vertical={false} />
      </button>
      <button
        type="button"
        className={`${styles.guideBtn} ${showGuideV ? styles.guideActive : ''}`}
        title="垂直中心辅助线（不写入图纸和 PNG）"
        aria-label="垂直中心辅助线"
        aria-pressed={showGuideV}
        data-testid="guide-v"
        onClick={() => store.toggleGuideV()}
      >
        <GuideIcon vertical />
      </button>
    </nav>
  );
}
