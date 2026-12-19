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
}

export type ExportArea =
  | { mode: 'full' }
  | { mode: 'bounds' }
  | { mode: 'custom'; x: number; y: number; width: number; height: number };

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
  legend: LegendEntry[];
  export: ExportSettings;
}

export type Tool = 'brush' | 'eraser' | 'select' | 'pan';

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

export const PROJECT_FORMAT = 'grid-design';
export const PROJECT_VERSION = 1;
