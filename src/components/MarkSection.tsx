import { Check, CircleDot } from 'lucide-react';
import { PRESET_NAMES, colorHex, contrastTextColor } from '../core/colors';
import { resolveMarkColorId } from '../core/marks';
import { store } from '../store/EditorStore';
import { useEditor } from '../store/useEditor';
import styles from './AnnotateSection.module.css';

export default function MarkSection(): JSX.Element {
  const doc = useEditor((s) => s.doc);
  const markColorId = useEditor((s) => s.markColorId);
  const rev = useEditor((s) => s.docRevision);
  void rev;
  const active = resolveMarkColorId(doc, markColorId) ?? '';
  const hex = colorHex(doc, active);
  const displayName = PRESET_NAMES[active] ? `${PRESET_NAMES[active]} ${hex}` : hex;

  return (
    <section className={styles.section} aria-label="标记工具">
      <h2 className={styles.title}>
        标记工具
        <CircleDot size={14} aria-hidden="true" />
      </h2>
      <p className={styles.mainHint}>左键放置实心圆点 · 右键单击删除标记 · 右键拖动画布</p>
      <div className={styles.subGroup}>
        <div className={styles.colorTitle}>标记颜色（调色盘）</div>
        <div className={styles.fontSwatchGrid} role="group" aria-label="标记颜色调色盘">
          {doc.palette.map((c) => {
            const on = c.id === active;
            const label = PRESET_NAMES[c.id] ? `${PRESET_NAMES[c.id]} ${c.hex}` : c.hex;
            return (
              <button
                key={c.id}
                type="button"
                className={`${styles.fontSwatch} ${on ? styles.fontSwatchActive : ''}`}
                style={{ background: c.hex }}
                aria-label={`标记颜色 ${c.hex}`}
                aria-pressed={on}
                title={label}
                data-testid={`mark-swatch-${c.id}`}
                onClick={() => store.setMarkColor(c.id)}
              >
                {on && (
                  <Check size={13} color={contrastTextColor(c.hex)} strokeWidth={3} aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
        <div className={styles.stampRow}>
          <div className={styles.stampPreview} aria-hidden="true">
            <span
              style={{
                display: 'inline-block',
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: hex,
                boxShadow: '0 0 0 2px #fff, 0 0 0 3px rgba(36, 59, 53, 0.25)',
              }}
            />
          </div>
          <p className="hint">
            当前标记颜色：{displayName}。共 {doc.marks.size} 个标记。
          </p>
        </div>
      </div>
      <p className="hint">
        标记位于方格交叉点（十字中心），始终为实心圆点，不影响格子的颜色与文字。左键单击放置，按住拖动沿路径连续放置（快拖不漏点）；同一点再次放置会替换颜色。
      </p>
      <p className="hint">
        右键单击已有标记删除（可撤销/重做），右键拖动仍平移画布；每次拖动只记一步历史。颜色取自项目调色盘，在笔刷工作区添加的自定义色也会出现在这里。
      </p>
    </section>
  );
}
