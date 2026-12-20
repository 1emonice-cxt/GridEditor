/** 核心数据类型：与 React 无关，可独立单元测试 */

export type CanvasMode = 'fixed' | 'infinite';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PaletteColor {
  id: string;
  hex: string;
}

export interface LegendEntry {
  colorId: string;
  label: string;
  visible: boolean;
  /** 标记图例说明（仅导出时作为交叉点圆点图例输出；留空不输出） */
  markLabel: string;
  /** 标记图例是否显示（仅影响导出时的标记图例，不影响颜色图例） */
  markVisible: boolean;
}

export type ExportArea =
  | { mode: 'full' }
  | { mode: 'bounds' }
  | { mode: 'custom'; x: number; y: number; width: number; height: number };

export type ExportLayout = 'vertical' | 'horizontal';
/** 导出清晰度倍率：按同一布局以 1×/2×/3× 像素重绘，而不是放大位图 */
export type ExportScale = 1 | 2 | 3;

export interface ExportSettings {
  title: string;
  description: string;
  signature: string;
  area: ExportArea;
  cellSize: number;
  gap: number;
  radius: number;
  showBorder: boolean;
  showBlank: boolean;
  /** 大写的 #RRGGBB 或 'transparent' */
  background: string;
  showLegend: boolean;
  showCounts: boolean;
  /** 版式：horizontal = 图左文右（横向），vertical = 上下排列（纵向） */
  layout: ExportLayout;
  /** 清晰度倍率（导出像素 = 逻辑尺寸 × scale） */
  scale: ExportScale;
}

export type TextColorMode = 'auto' | 'custom';

/** 单格标注（内容与颜色独立；空白/有色格均可承载） */
export interface CellText {
  text: string;
  colorMode: TextColorMode;
  /** 仅 colorMode === 'custom' 时使用，大写 #RRGGBB */
  customColor: string | null;
}

/** 区域文字标注：不可与其它区域或单格标注重叠 */
export interface AreaAnnotation {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  colorMode: TextColorMode;
  customColor: string | null;
}

export interface GridDoc {
  mode: CanvasMode;
  /** 固定图纸列数；无限图纸为 0 */
  width: number;
  /** 固定图纸行数；无限图纸为 0 */
  height: number;
  palette: PaletteColor[];
  /** 稀疏坐标表：key 为 "x,y"，value 为 colorId；空白格不在表中 */
  cells: Map<string, string>;
  /** 单格标注（内容），key 为 "x,y"；与颜色属性相互独立 */
  cellTexts: Map<string, CellText>;
  /** 区域文字标注集合 */
  areas: AreaAnnotation[];
  /** 标记（方格交叉点上的实心圆点），key 为顶点坐标 "vx,vy"，value 为 colorId */
  marks: Map<string, string>;
  legend: LegendEntry[];
  export: ExportSettings;
}

export type Tool = 'brush' | 'eraser' | 'select' | 'pan' | 'annotate' | 'mark';

export interface CellTextChange {
  x: number;
  y: number;
  before: CellText | null;
  after: CellText | null;
}

export interface AreaChange {
  id: string;
  before: AreaAnnotation | null;
  after: AreaAnnotation | null;
}

/** 标记变更：坐标为方格顶点（交叉点） */
export interface MarkChange {
  x: number;
  y: number;
  before: string | null;
  after: string | null;
}

export interface CellChange {
  x: number;
  y: number;
  before: string | null;
  after: string | null;
}

export interface LegendChange {
  colorId: string;
  before: string;
  after: string;
  /** 自动写入的说明：撤销/重做时仅当当前说明仍等于本次写入值时回滚，避免覆盖用户后续手动编辑 */
  lenient?: boolean;
}

export type Command =
  | { type: 'cells'; changes: CellChange[] }
  | { type: 'cellTexts'; changes: CellTextChange[] }
  | { type: 'areas'; changes: AreaChange[] }
  | { type: 'marks'; changes: MarkChange[] }
  | { type: 'legend'; changes: LegendChange[] }
  | {
      type: 'extend';
      dx: number;
      dy: number;
      oldWidth: number;
      oldHeight: number;
      newWidth: number;
      newHeight: number;
      beforeArea: ExportArea;
      afterArea: ExportArea;
      beforeSelection: Rect | null;
      afterSelection: Rect | null;
    }
  | { type: 'composite'; commands: Command[] };

export interface HistoryEntry {
  label: string;
  command: Command;
  bytes: number;
}

/* ---------- 容量与限制 ---------- */

/** 单文件上限 32 MiB */
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
/** 最多 100 万有色格 */
export const MAX_CELLS = 1_000_000;
/** 单边最大画布格数 */
export const MAX_CANVAS_DIM = 100_000;
/** 画布总格数（宽 × 高）上限，用于避免无法处理的超大固定图纸 */
export const MAX_CANVAS_AREA = 1_000_000_000;
/** 导出单边上限 (px) */
export const MAX_EXPORT_SIDE = 8192;
/** 导出总面积上限 (px²) */
export const MAX_EXPORT_PIXELS = 16_000_000;
/** 选区/批量操作单次最多处理的格数 */
export const MAX_BATCH_CELLS = 1_000_000;
/** 历史最多 100 步 */
export const MAX_HISTORY_ENTRIES = 100;
/** 历史最多 64 MiB */
export const MAX_HISTORY_BYTES = 64 * 1024 * 1024;
/** 区域文字标注数量上限 */
export const MAX_AREAS = 2000;
/** 区域文字长度上限（字符数） */
export const MAX_AREA_TEXT_LENGTH = 5000;
/** 标记（交叉点圆点）数量上限 */
export const MAX_MARKS = 100_000;

export const PROJECT_FORMAT = 'grid-design';
/** 当前写出的工程格式版本（v2 新增 annotations；v3 新增 marks 与导出版式/清晰度；旧版可读取并补齐默认值） */
export const PROJECT_VERSION = 3;
/** 支持读取的版本 */
export const SUPPORTED_PROJECT_VERSIONS = [1, 2, 3] as const;
