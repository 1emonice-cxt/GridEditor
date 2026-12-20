import { z } from 'zod';
import { validateStampText } from './annotations';
import { ensureLegendEntries } from './doc';
import { parseKey, rectContains, rectsIntersect } from './geometry';
import {
  MAX_AREAS,
  MAX_AREA_TEXT_LENGTH,
  MAX_CANVAS_AREA,
  MAX_CANVAS_DIM,
  MAX_CELLS,
  MAX_FILE_BYTES,
  MAX_MARKS,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  SUPPORTED_PROJECT_VERSIONS,
  type AreaAnnotation,
  type CellText,
  type ExportArea,
  type ExportSettings,
  type GridDoc,
  type LegendEntry,
  type PaletteColor,
} from './types';

export type ProjectErrorCode =
  | 'too-large'
  | 'invalid-json'
  | 'invalid-structure'
  | 'unsupported-version'
  | 'out-of-bounds'
  | 'invalid-color'
  | 'too-many-cells';

export class ProjectFileError extends Error {
  readonly code: ProjectErrorCode;

  constructor(code: ProjectErrorCode, message: string) {
    super(message);
    this.name = 'ProjectFileError';
    this.code = code;
  }
}

const safeInt = z
  .number()
  .refine((n) => Number.isSafeInteger(n), { message: '必须是安全整数' });

const boundedInt = (min: number, max: number) =>
  z.number().refine((n) => Number.isSafeInteger(n) && n >= min && n <= max, {
    message: `必须是 ${min}–${max} 的整数`,
  });

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, { message: '必须是六位 HEX 颜色' })
  .transform((s) => s.toUpperCase());

const backgroundSchema = z
  .string()
  .refine((s) => s === 'transparent' || /^#[0-9a-fA-F]{6}$/.test(s), {
    message: '背景必须为 HEX 颜色或 transparent',
  })
  .transform((s) => (s === 'transparent' ? 'transparent' : s.toUpperCase()));

const paletteSchema = z
  .array(
    z
      .object({
        id: z.string().min(1).max(200),
        hex: hexColor,
      })
      .strict(),
  )
  .min(1, { message: '调色盘不能为空' })
  .max(4096, { message: '调色盘颜色过多' });

const legendSchema = z
  .array(
    z
      .object({
        colorId: z.string().min(1).max(200),
        label: z.string().max(500),
        visible: z.boolean(),
        // v3 新增标记图例字段：旧文件缺少时按空说明、显示补齐
        markLabel: z.string().max(500).optional(),
        markVisible: z.boolean().optional(),
      })
      .strict(),
  )
  .max(4096);

const colorModeSchema = z.enum(['auto', 'custom']);
const annotationColorSchema = z.union([hexColor, z.null()]).optional();

const annotationCellSchema = z
  .object({
    x: safeInt,
    y: safeInt,
    text: z.string().max(64),
    colorMode: colorModeSchema,
    color: annotationColorSchema,
  })
  .strict();

const annotationAreaSchema = z
  .object({
    id: z.string().min(1).max(100),
    x: safeInt,
    y: safeInt,
    width: boundedInt(1, Number.MAX_SAFE_INTEGER),
    height: boundedInt(1, Number.MAX_SAFE_INTEGER),
    text: z.string().max(MAX_AREA_TEXT_LENGTH),
    colorMode: colorModeSchema,
    color: annotationColorSchema,
  })
  .strict();

const annotationsSchema = z
  .object({
    cells: z.array(annotationCellSchema).max(MAX_CELLS),
    areas: z.array(annotationAreaSchema).max(MAX_AREAS),
  })
  .strict();

const areaSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('full') }).strict(),
  z.object({ mode: z.literal('bounds') }).strict(),
  z
    .object({
      mode: z.literal('custom'),
      x: safeInt,
      y: safeInt,
      width: boundedInt(1, Number.MAX_SAFE_INTEGER),
      height: boundedInt(1, Number.MAX_SAFE_INTEGER),
    })
    .strict(),
]);

const exportSchema = z
  .object({
    title: z.string().max(500),
    description: z.string().max(5000),
    signature: z.string().max(200),
    area: areaSchema,
    cellSize: boundedInt(1, 2048),
    gap: boundedInt(0, 2048),
    radius: boundedInt(0, Number.MAX_SAFE_INTEGER),
    showBorder: z.boolean(),
    showBlank: z.boolean(),
    background: backgroundSchema,
    showLegend: z.boolean(),
    showCounts: z.boolean(),
    // v3 新增：旧文件缺少时按新默认（横向版式、2× 清晰度）补齐
    layout: z.enum(['horizontal', 'vertical']).optional(),
    scale: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })
  .strict();

const canvasSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('fixed'),
      width: boundedInt(1, MAX_CANVAS_DIM),
      height: boundedInt(1, MAX_CANVAS_DIM),
    })
    .strict(),
  z.object({ mode: z.literal('infinite') }).strict(),
]);

const projectSchema = z
  .object({
    format: z.literal(PROJECT_FORMAT),
    version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    canvas: canvasSchema,
    palette: paletteSchema,
    cells: z.array(z.tuple([safeInt, safeInt, z.string().min(1).max(200)])),
    annotations: annotationsSchema.optional(),
    // v3 新增：标记（交叉点圆点），旧版缺少时按空集合读取
    marks: z
      .array(z.tuple([safeInt, safeInt, z.string().min(1).max(200)]))
      .max(MAX_MARKS)
      .optional(),
    legend: legendSchema,
    export: exportSchema,
  })
  .strict();

function formatZodError(err: z.ZodError): string {
  const first = err.issues[0];
  if (!first) return '结构校验失败';
  const path = first.path.length > 0 ? first.path.join('.') : '根对象';
  return `${path}：${first.message}`;
}

/** 读取并校验候选工程文件（先检查大小，再解析结构，最后做语义检查） */
export function parseProjectFile(text: string, byteLength?: number): GridDoc {
  const size = byteLength ?? new TextEncoder().encode(text).byteLength;
  if (size > MAX_FILE_BYTES) {
    throw new ProjectFileError('too-large', '文件过大：超过 32 MiB 上限');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectFileError('invalid-json', '文件损坏：不是有效的 JSON 文本');
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ProjectFileError('invalid-structure', '文件损坏：工程根节点必须是对象');
  }
  const obj = raw as Record<string, unknown>;

  if (obj.format !== PROJECT_FORMAT) {
    throw new ProjectFileError('invalid-structure', '文件损坏：格式标识不是 grid-design');
  }
  if (obj.version !== 1 && obj.version !== 2 && obj.version !== 3) {
    if (typeof obj.version === 'number') {
      throw new ProjectFileError(
        'unsupported-version',
        `版本不支持：文件版本 ${obj.version}，当前支持版本 ${SUPPORTED_PROJECT_VERSIONS.join('、')}`,
      );
    }
    throw new ProjectFileError('invalid-structure', '文件损坏：缺少有效的版本号');
  }
  if (Array.isArray(obj.cells) && obj.cells.length > MAX_CELLS) {
    throw new ProjectFileError('too-many-cells', `有色格数量超过上限 ${MAX_CELLS.toLocaleString()}`);
  }

  const parsed = projectSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProjectFileError('invalid-structure', `文件损坏：${formatZodError(parsed.error)}`);
  }
  const data = parsed.data;

  // 固定图纸尺寸总量限制
  if (data.canvas.mode === 'fixed' && data.canvas.width * data.canvas.height > MAX_CANVAS_AREA) {
    throw new ProjectFileError('invalid-structure', '文件损坏：图纸总格数超过上限');
  }

  // 调色盘：ID 与色值各自唯一
  const palette: PaletteColor[] = [];
  const hexSet = new Set<string>();
  const idSet = new Set<string>();
  for (const c of data.palette) {
    if (idSet.has(c.id)) {
      throw new ProjectFileError('invalid-structure', `文件损坏：调色盘颜色 ID 重复（${c.id}）`);
    }
    if (hexSet.has(c.hex)) {
      throw new ProjectFileError('invalid-structure', `文件损坏：调色盘色值重复（${c.hex}）`);
    }
    idSet.add(c.id);
    hexSet.add(c.hex);
    palette.push({ id: c.id, hex: c.hex });
  }

  // 格子：坐标越界、颜色引用、重复坐标
  const cells = new Map<string, string>();
  const seen = new Set<string>();
  for (const [x, y, colorId] of data.cells) {
    if (data.canvas.mode === 'fixed') {
      if (x < 0 || y < 0 || x >= data.canvas.width || y >= data.canvas.height) {
        throw new ProjectFileError(
          'out-of-bounds',
          `坐标越界：(${x}, ${y}) 超出固定图纸 ${data.canvas.width}×${data.canvas.height} 范围`,
        );
      }
    }
    if (!idSet.has(colorId)) {
      throw new ProjectFileError(
        'invalid-color',
        `颜色引用无效：格子 (${x}, ${y}) 引用了不存在的颜色 ${colorId}`,
      );
    }
    const key = `${x},${y}`;
    if (seen.has(key)) {
      throw new ProjectFileError('invalid-structure', `文件损坏：重复坐标 (${x}, ${y})`);
    }
    seen.add(key);
    cells.set(key, colorId);
  }

  // 标注（v2）：单格标注与区域文字；旧版 v1 缺少 annotations 按空集合读取
  const annData = data.annotations ?? { cells: [], areas: [] };
  const cellTexts = new Map<string, CellText>();
  for (const item of annData.cells) {
    if (data.canvas.mode === 'fixed') {
      if (
        item.x < 0 ||
        item.y < 0 ||
        item.x >= data.canvas.width ||
        item.y >= data.canvas.height
      ) {
        throw new ProjectFileError(
          'out-of-bounds',
          `坐标越界：单格标注 (${item.x}, ${item.y}) 超出固定图纸 ${data.canvas.width}×${data.canvas.height} 范围`,
        );
      }
    }
    const checked = validateStampText(item.text);
    if (!checked.ok) {
      throw new ProjectFileError('invalid-structure', `文件损坏：单格标注内容无效（${item.text}）：${checked.error}`);
    }
    if (item.colorMode === 'custom' && !item.color) {
      throw new ProjectFileError('invalid-structure', '文件损坏：单格标注使用自定义颜色但缺少颜色值');
    }
    const key = `${item.x},${item.y}`;
    if (cellTexts.has(key)) {
      throw new ProjectFileError('invalid-structure', `文件损坏：单格标注坐标重复 (${item.x}, ${item.y})`);
    }
    cellTexts.set(key, {
      text: checked.char,
      colorMode: item.colorMode,
      customColor: item.colorMode === 'custom' ? item.color! : null,
    });
  }

  const areas: AreaAnnotation[] = [];
  const areaIdSet = new Set<string>();
  for (const item of annData.areas) {
    if (!areaIdSet.has(item.id)) {
      areaIdSet.add(item.id);
    } else {
      throw new ProjectFileError('invalid-structure', `文件损坏：区域标注 ID 重复（${item.id}）`);
    }
    if (data.canvas.mode === 'fixed') {
      if (
        item.x < 0 ||
        item.y < 0 ||
        item.x + item.width > data.canvas.width ||
        item.y + item.height > data.canvas.height
      ) {
        throw new ProjectFileError(
          'out-of-bounds',
          `坐标越界：区域标注「${item.id}」超出固定图纸 ${data.canvas.width}×${data.canvas.height} 范围`,
        );
      }
    }
    if (item.text.trim() === '') {
      throw new ProjectFileError('invalid-structure', `文件损坏：区域标注「${item.id}」文字不能为空`);
    }
    if (item.colorMode === 'custom' && !item.color) {
      throw new ProjectFileError('invalid-structure', `文件损坏：区域标注「${item.id}」使用自定义颜色但缺少颜色值`);
    }
    const area: AreaAnnotation = {
      id: item.id,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      text: item.text,
      colorMode: item.colorMode,
      customColor: item.colorMode === 'custom' ? item.color! : null,
    };
    for (const other of areas) {
      if (rectsIntersect(area, other)) {
        throw new ProjectFileError(
          'invalid-structure',
          `文件损坏：区域标注重叠（${other.id} 与 ${area.id}）`,
        );
      }
    }
    for (const key of cellTexts.keys()) {
      const [x, y] = parseKey(key);
      if (rectContains(area, x, y)) {
        throw new ProjectFileError(
          'invalid-structure',
          `文件损坏：区域标注「${area.id}」覆盖了单格标注 (${x}, ${y})`,
        );
      }
    }
    areas.push(area);
  }

  // 标记（v3）：交叉点圆点；固定图纸顶点范围为 0..W、0..H（含两端）
  const marks = new Map<string, string>();
  for (const [x, y, colorId] of data.marks ?? []) {
    if (data.canvas.mode === 'fixed') {
      if (x < 0 || y < 0 || x > data.canvas.width || y > data.canvas.height) {
        throw new ProjectFileError(
          'out-of-bounds',
          `坐标越界：标记 (${x}, ${y}) 超出固定图纸 ${data.canvas.width}×${data.canvas.height} 的交叉点范围`,
        );
      }
    }
    if (!idSet.has(colorId)) {
      throw new ProjectFileError(
        'invalid-color',
        `颜色引用无效：标记 (${x}, ${y}) 引用了不存在的颜色 ${colorId}`,
      );
    }
    const key = `${x},${y}`;
    if (marks.has(key)) {
      throw new ProjectFileError('invalid-structure', `文件损坏：标记坐标重复 (${x}, ${y})`);
    }
    marks.set(key, colorId);
  }

  // 图例：颜色引用有效、每色一条
  const legendIds = new Set<string>();
  for (const item of data.legend) {
    if (!idSet.has(item.colorId)) {
      throw new ProjectFileError('invalid-color', `颜色引用无效：图例引用了不存在的颜色 ${item.colorId}`);
    }
    if (legendIds.has(item.colorId)) {
      throw new ProjectFileError('invalid-structure', `文件损坏：图例颜色 ${item.colorId} 重复`);
    }
    legendIds.add(item.colorId);
  }
  const legend: LegendEntry[] = ensureLegendEntries(
    palette,
    data.legend.map((l) => ({
      colorId: l.colorId,
      label: l.label,
      visible: l.visible,
      markLabel: l.markLabel ?? '',
      markVisible: l.markVisible ?? true,
    })),
  );

  // 导出设置语义检查
  const { area, radius, cellSize } = data.export;
  if (radius > cellSize / 2) {
    throw new ProjectFileError('invalid-structure', '文件损坏：圆角不能超过半边长');
  }
  if (area.mode === 'full' && data.canvas.mode === 'infinite') {
    throw new ProjectFileError('invalid-structure', '文件损坏：无限图纸不支持完整图纸导出范围');
  }
  if (area.mode === 'custom' && data.canvas.mode === 'fixed') {
    if (
      area.x < 0 ||
      area.y < 0 ||
      area.x + area.width > data.canvas.width ||
      area.y + area.height > data.canvas.height
    ) {
      throw new ProjectFileError('out-of-bounds', '坐标越界：自定义导出范围超出固定图纸');
    }
  }

  const exportArea: ExportArea = area.mode === 'custom'
    ? { mode: 'custom', x: area.x, y: area.y, width: area.width, height: area.height }
    : { mode: area.mode };

  const exportSettings: ExportSettings = {
    title: data.export.title,
    description: data.export.description,
    signature: data.export.signature,
    area: exportArea,
    cellSize: data.export.cellSize,
    gap: data.export.gap,
    radius: data.export.radius,
    showBorder: data.export.showBorder,
    showBlank: data.export.showBlank,
    background: data.export.background,
    showLegend: data.export.showLegend,
    showCounts: data.export.showCounts,
    layout: data.export.layout ?? 'horizontal',
    scale: data.export.scale ?? 2,
  };

  return {
    mode: data.canvas.mode,
    width: data.canvas.mode === 'fixed' ? data.canvas.width : 0,
    height: data.canvas.mode === 'fixed' ? data.canvas.height : 0,
    palette,
    cells,
    cellTexts,
    areas,
    marks,
    legend,
    export: exportSettings,
  };
}

/** 序列化为规范化的 UTF-8 JSON 文本（.grid 文件内容） */
export function serializeProject(doc: GridDoc): string {
  const sortedCells: Array<[number, number, string]> = [];
  for (const [key, colorId] of doc.cells) {
    const [x, y] = parseKey(key);
    sortedCells.push([x, y, colorId]);
  }
  sortedCells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  const sortedCellTexts: Array<{
    x: number;
    y: number;
    text: string;
    colorMode: 'auto' | 'custom';
    color: string | null;
  }> = [];
  for (const [key, t] of doc.cellTexts) {
    const [x, y] = parseKey(key);
    sortedCellTexts.push({
      x,
      y,
      text: t.text,
      colorMode: t.colorMode,
      color: t.colorMode === 'custom' && t.customColor ? t.customColor.toUpperCase() : null,
    });
  }
  sortedCellTexts.sort((a, b) => a.y - b.y || a.x - b.x);

  const sortedAreas = [...doc.areas]
    .sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))
    .map((a) => ({
      id: a.id,
      x: a.x,
      y: a.y,
      width: a.width,
      height: a.height,
      text: a.text,
      colorMode: a.colorMode,
      color: a.colorMode === 'custom' && a.customColor ? a.customColor.toUpperCase() : null,
    }));

  const sortedMarks: Array<[number, number, string]> = [];
  for (const [key, colorId] of doc.marks) {
    const [x, y] = key.split(',').map(Number);
    sortedMarks.push([x, y, colorId]);
  }
  sortedMarks.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  const area =
    doc.export.area.mode === 'custom'
      ? {
          mode: 'custom',
          x: doc.export.area.x,
          y: doc.export.area.y,
          width: doc.export.area.width,
          height: doc.export.area.height,
        }
      : { mode: doc.export.area.mode };

  const obj = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    canvas:
      doc.mode === 'fixed'
        ? { mode: 'fixed', width: doc.width, height: doc.height }
        : { mode: 'infinite' },
    palette: doc.palette.map((c) => ({ id: c.id, hex: c.hex.toUpperCase() })),
    cells: sortedCells,
    annotations: { cells: sortedCellTexts, areas: sortedAreas },
    marks: sortedMarks,
    legend: doc.legend.map((l) => ({
      colorId: l.colorId,
      label: l.label,
      visible: l.visible,
      markLabel: l.markLabel,
      markVisible: l.markVisible,
    })),
    export: {
      title: doc.export.title,
      description: doc.export.description,
      signature: doc.export.signature,
      area,
      cellSize: doc.export.cellSize,
      gap: doc.export.gap,
      radius: doc.export.radius,
      showBorder: doc.export.showBorder,
      showBlank: doc.export.showBlank,
      background:
        doc.export.background === 'transparent' ? 'transparent' : doc.export.background.toUpperCase(),
      showLegend: doc.export.showLegend,
      showCounts: doc.export.showCounts,
      layout: doc.export.layout,
      scale: doc.export.scale,
    },
  };
  return JSON.stringify(obj, null, 2);
}

/** 保存基准签名：与文件内容一致，用于判断是否有未保存修改 */
export function contentSignature(doc: GridDoc): string {
  return serializeProject(doc);
}

