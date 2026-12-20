import { Settings2, SquareDashed } from 'lucide-react';
import { PRESET_NAMES, colorHex } from '../core/colors';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import { ExtendSection, PaletteSection, ReplaceSection } from './RightOpsSections';
import AnnotateSection from './AnnotateSection';
import MarkSection from './MarkSection';
import styles from './Editor.module.css';

export function colorDisplayName(id: string, hex: string): string {
  return PRESET_NAMES[id] ? `${PRESET_NAMES[id]} ${hex}` : hex;
}

function ToolPropsSection(): JSX.Element {
  const tool = useEditor((s) => s.tool);
  const brushSize = useEditor((s) => s.brushSize);
  const colorId = useEditor((s) => s.colorId);
  const selection = useEditor((s) => s.selection);
  const doc = useEditor((s) => s.doc);
  const rev = useEditor((s) => s.docRevision);
  void rev;

  const sizes: Array<1 | 2 | 3> = [1, 2, 3];
  const hex = colorHex(doc, colorId);

  return (
    <section className={styles.section} aria-label="工具属性">
      <h2 className={styles.sectionTitle}>
        {tool === 'brush' ? '笔刷' : tool === 'eraser' ? '橡皮擦' : tool === 'select' ? '矩形选区' : '平移视图'}
        <Settings2 size={14} aria-hidden="true" />
      </h2>

      {(tool === 'brush' || tool === 'eraser') && (
        <>
          <div className={styles.sizeRowBtns} role="group" aria-label="笔刷尺寸">
            {sizes.map((s) => (
              <button
                key={s}
                type="button"
                className={`${styles.sizeBtn} ${brushSize === s ? styles.sizeActive : ''}`}
                aria-pressed={brushSize === s}
                title={
                  s === 1
                    ? '1×1 命中指针所在格'
                    : s === 2
                      ? '2×2 以指针所在格为左上角'
                      : '3×3 以指针所在格为中心'
                }
                data-testid={`brush-size-${s}`}
                onClick={() => store.setBrushSize(s)}
              >
                {s}×{s}
              </button>
            ))}
          </div>
          {tool === 'brush' ? (
            <p className="hint">
              当前颜色：{colorDisplayName(colorId, hex)}。边缘超出固定图纸的部分会自动截去。
            </p>
          ) : (
            <p className="hint">擦除使格子恢复空白，擦过空白格不会产生历史记录。</p>
          )}
        </>
      )}

      {tool === 'select' && (
        <>
          <div className={styles.swapInfo} data-testid="selection-info">
            {selection
              ? `已选 ${selection.width} × ${selection.height} 格，起点 列 ${selection.x + 1}、行 ${selection.y + 1}`
              : '尚未框选区域。在画布上拖动框选，支持反向拖动与单格选区。'}
          </div>
          <div className={styles.btnRow}>
            <button
              type="button"
              className="btn btnSoft btnSm"
              data-testid="fill-selection"
              disabled={!selection}
              title="用当前颜色填充选区内的全部格子（一次撤销）"
              onClick={() => store.fillSelection()}
            >
              填充选区
            </button>
            <button
              type="button"
              className="btn btnSm"
              data-testid="clear-selection"
              disabled={!selection}
              title="擦除选区内的所有有色格（一次撤销）"
              onClick={() => store.clearSelection()}
            >
              清空选区
            </button>
            <button
              type="button"
              className="btn btnSm btnGhost"
              data-testid="cancel-selection"
              disabled={!selection}
              title="取消选区（Esc）"
              onClick={() => store.cancelSelection()}
            >
              取消选区
            </button>
          </div>
          <p className="hint">
            <SquareDashed size={12} style={{ verticalAlign: '-2px' }} aria-hidden="true" /> 填充使用当前颜色。Delete
            清空选区；无选区时 Delete 不会修改内容。切回笔刷或橡皮会退出选区。
          </p>
        </>
      )}

      {tool === 'pan' && (
        <p className="hint">
          左键拖动平移视图；任何工具下都可使用右键拖动或中键拖动临时平移，结束后恢复原工具且不产生笔迹。
        </p>
      )}
    </section>
  );
}

export default function RightPanel(): JSX.Element {
  const docMode = useEditor((s) => s.doc.mode);
  const tool = useEditor((s) => s.tool);
  return (
    <aside className={styles.rightPanel} aria-label="属性面板">
      {tool === 'annotate' ? (
        <>
          {/* 标注工作区：使用标注面板自带的字体颜色调色盘，不显示笔刷调色盘与颜色替换 */}
          <AnnotateSection />
          {docMode === 'fixed' && <ExtendSection />}
        </>
      ) : tool === 'mark' ? (
        <>
          {/* 标记工作区：自带标记颜色调色盘，不显示笔刷调色盘与颜色替换 */}
          <MarkSection />
          {docMode === 'fixed' && <ExtendSection />}
        </>
      ) : (
        <>
          <ToolPropsSection />
          <PaletteSection />
          {docMode === 'fixed' && <ExtendSection />}
          <ReplaceSection />
        </>
      )}
    </aside>
  );
}
