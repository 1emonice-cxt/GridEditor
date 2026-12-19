import type { GridDoc, PaletteColor } from './types';

export interface PresetColor extends PaletteColor {
  name: string;
}

/** FR-04 建议的 16 色预设 */
export const PRESET_COLORS: PresetColor[] = [
  { id: 'red', hex: '#E34D59', name: '红' },
  { id: 'pink', hex: '#F3A6C4', name: '粉' },
  { id: 'orange', hex: '#F28C45', name: '橙' },
  { id: 'yellow', hex: '#F9B83C', name: '黄' },
  { id: 'green-dark', hex: '#579F58', name: '深绿' },
  { id: 'green-light', hex: '#C5E59A', name: '浅绿' },
  { id: 'blue', hex: '#3875BE', name: '蓝' },
  { id: 'blue-light', hex: '#91C9F7', name: '浅蓝' },
  { id: 'purple', hex: '#A36BD6', name: '紫' },
  { id: 'purple-light', hex: '#D4B9F3', name: '浅紫' },
  { id: 'brown', hex: '#976B4F', name: '棕' },
  { id: 'brown-light', hex: '#D9B58C', name: '浅棕' },
  { id: 'black', hex: '#252932', name: '黑' },
  { id: 'gray-dark', hex: '#737B87', name: '深灰' },
  { id: 'gray-light', hex: '#D5DAE1', name: '浅灰' },
  { id: 'white', hex: '#FFFFFF', name: '白' },
];

export const PRESET_NAMES: Record<string, string> = Object.fromEntries(
  PRESET_COLORS.map((c) => [c.id, c.name]),
);

export const DEFAULT_COLOR_ID = 'green-dark';

const HEX_RE = /^#[0-9A-F]{6}$/;

/**
 * 规范化用户输入的颜色：去空白、补 #、转大写。
 * 只接受六位 HEX；非法返回 null。
 */
export function normalizeHex(input: string): string | null {
  let s = input.trim().toUpperCase();
  if (!s) return null;
  if (!s.startsWith('#')) s = `#${s}`;
  if (!HEX_RE.test(s)) return null;
  return s;
}

export function isValidHex(hex: string): boolean {
  return HEX_RE.test(hex);
}

/** 解析不透明颜色的 RGB，非法返回 null */
export function hexToRgb(hex: string): [number, number, number] | null {
  if (!HEX_RE.test(hex.toUpperCase())) return null;
  const v = hex.toUpperCase();
  return [
    parseInt(v.slice(1, 3), 16),
    parseInt(v.slice(3, 5), 16),
    parseInt(v.slice(5, 7), 16),
  ];
}

export function hexToRgba(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(0,0,0,${alpha})`;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

/** 根据亮度返回可读的对比文字色（用于色块勾选等） */
export function contrastTextColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#243B35';
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? '#243B35' : '#FFFFFF';
}

export function findColorByHex(palette: PaletteColor[], hex: string): PaletteColor | undefined {
  const up = hex.toUpperCase();
  return palette.find((c) => c.hex.toUpperCase() === up);
}

export function colorHex(doc: GridDoc, colorId: string): string {
  return doc.palette.find((c) => c.id === colorId)?.hex ?? '#000000';
}

/** 为新颜色生成唯一 ID（同值复用由调用方先行判断） */
export function makeColorId(palette: PaletteColor[], hex: string): string {
  const base = `custom-${hex.slice(1).toLowerCase()}`;
  if (!palette.some((c) => c.id === base)) return base;
  let n = 2;
  while (palette.some((c) => c.id === `${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function nextPresetPalette(): PaletteColor[] {
  return PRESET_COLORS.map(({ id, hex }) => ({ id, hex }));
}
