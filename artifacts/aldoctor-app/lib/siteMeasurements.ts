import type { SiteMeasurementMethod } from '@workspace/api-client-react';

export type Dimension = 'length' | 'width' | 'height' | 'quantity';

export type MethodInfo = {
  value: SiteMeasurementMethod;
  label: string;
  short: string;
  formula: string;
  unit: string;
  unitLabel: string;
  dims: Dimension[];
  repeat: boolean;
  deduction: boolean;
  icon: 'square' | 'maximize' | 'layout' | 'grid' | 'droplet' | 'box' | 'minus' | 'hash' | 'tag';
};

export const FLOOR_SKIRTING_FACTOR = 1.5;

export const METHODS: MethodInfo[] = [
  { value: 'room_walls', label: 'جدران غرفة (المحيط × الارتفاع)', short: 'جدران غرفة', formula: '(الطول×2 + العرض×2) × الارتفاع', unit: 'm2', unitLabel: 'م²', dims: ['length', 'width', 'height'], repeat: true, deduction: true, icon: 'square' },
  { value: 'facade', label: 'واجهة / جدار (الطول × الارتفاع)', short: 'واجهة / جدار', formula: 'الطول × الارتفاع', unit: 'm2', unitLabel: 'م²', dims: ['length', 'height'], repeat: true, deduction: true, icon: 'maximize' },
  { value: 'floor_skirting', label: 'أرضية غرفة × 1.5 (بدل النعلات)', short: 'أرضية × 1.5', formula: 'الطول × العرض × 1.5', unit: 'm2', unitLabel: 'م²', dims: ['length', 'width'], repeat: true, deduction: true, icon: 'grid' },
  { value: 'wet_room', label: 'مطبخ / حمام (أرضية + جدران)', short: 'أرضية + جدران', formula: 'الطول×العرض + (الطول×2 + العرض×2)×الارتفاع', unit: 'm2', unitLabel: 'م²', dims: ['length', 'width', 'height'], repeat: true, deduction: true, icon: 'droplet' },
  { value: 'area', label: 'مساحة (الطول × العرض)', short: 'مساحة', formula: 'الطول × العرض', unit: 'm2', unitLabel: 'م²', dims: ['length', 'width'], repeat: true, deduction: true, icon: 'layout' },
  { value: 'volume', label: 'حجم (طول × عرض × ارتفاع)', short: 'حجم', formula: 'الطول × العرض × الارتفاع/العمق', unit: 'm3', unitLabel: 'م³', dims: ['length', 'width', 'height'], repeat: true, deduction: false, icon: 'box' },
  { value: 'linear', label: 'متر طولي', short: 'متر طولي', formula: 'الطول', unit: 'linear_meter', unitLabel: 'م.ط', dims: ['length'], repeat: true, deduction: false, icon: 'minus' },
  { value: 'count', label: 'عدد (قواعد، قطع...)', short: 'عدد', formula: 'العدد', unit: 'piece', unitLabel: 'عدد', dims: ['quantity'], repeat: false, deduction: false, icon: 'hash' },
  { value: 'lump_sum', label: 'مقطوعية', short: 'مقطوعية', formula: 'الكمية', unit: 'lump_sum', unitLabel: 'مقطوعية', dims: ['quantity'], repeat: false, deduction: false, icon: 'tag' },
];

export const methodInfo = (method: string): MethodInfo =>
  METHODS.find((item) => item.value === method) ?? METHODS[METHODS.length - 1]!;

export const unitLabel = (unit: string): string =>
  ({ m2: 'م²', m3: 'م³', linear_meter: 'م.ط', piece: 'عدد', lump_sum: 'مقطوعية' } as Record<string, string>)[unit] ?? unit;

export const DIMENSION_LABELS: Record<Dimension, string> = {
  length: 'الطول (م)',
  width: 'العرض (م)',
  height: 'الارتفاع (م)',
  quantity: 'العدد / الكمية',
};

/** Ready-to-start trades. The engineer can change the method for every individual item. */
export const DEFAULT_TRADES: Array<{ name: string; method: SiteMeasurementMethod }> = [
  { name: 'عظم البناء', method: 'area' },
  { name: 'عظم السور', method: 'facade' },
  { name: 'طوب', method: 'facade' },
  { name: 'طمم', method: 'volume' },
  { name: 'الاكستارة', method: 'area' },
  { name: 'بلاط', method: 'floor_skirting' },
  { name: 'كسارة', method: 'room_walls' },
];

/** Suggested new trades shown when adding a trade (any name is accepted). */
export const TRADE_SUGGESTIONS: Array<{ name: string; method: SiteMeasurementMethod }> = [
  { name: 'دهان', method: 'room_walls' },
  { name: 'جبس بورد', method: 'area' },
  { name: 'حفر قواعد', method: 'volume' },
  { name: 'قصارة', method: 'room_walls' },
  { name: 'عزل', method: 'area' },
];

export const numberFromText = (value: string): number | null => {
  const normalized = value
    .trim()
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[٫,]/g, '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

export type ItemValues = {
  method: SiteMeasurementMethod;
  length: number | null;
  width: number | null;
  height: number | null;
  quantity: number | null;
  repeat: number | null;
  deduction: number | null;
};

/** Mirrors the server calculation so engineers see the exact quantity before saving. */
export function calculateQuantity(values: ItemValues): number | null {
  const info = methodInfo(values.method);
  for (const dim of info.dims) {
    const value = values[dim];
    if (value === null || value <= 0) return null;
  }
  const l = values.length ?? 0;
  const w = values.width ?? 0;
  const h = values.height ?? 0;
  const q = values.quantity ?? 0;
  let base: number;
  switch (values.method) {
    case 'room_walls': base = 2 * (l + w) * h; break;
    case 'facade': base = l * h; break;
    case 'area': base = l * w; break;
    case 'floor_skirting': base = l * w * FLOOR_SKIRTING_FACTOR; break;
    case 'wet_room': base = l * w + 2 * (l + w) * h; break;
    case 'volume': base = l * w * h; break;
    case 'linear': base = l; break;
    default: base = q;
  }
  const repeat = info.repeat ? values.repeat ?? 1 : 1;
  const deduction = info.deduction ? values.deduction ?? 0 : 0;
  if (repeat <= 0 || deduction < 0) return null;
  const result = base * repeat - deduction;
  return result > 0 ? Math.round(result * 1000) / 1000 : null;
}

export const formatQty = (value: number) =>
  value.toLocaleString('en-US', { maximumFractionDigits: 3 });

export const formatAmount = (value: number) =>
  `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;

/** Short human-readable breakdown, e.g. "4 × 3 × 2.8". */
export function dimensionSummary(item: {
  method: string;
  length: number | null;
  width: number | null;
  height: number | null;
  quantity: number | null;
  repeat: number;
  deduction: number;
}): string {
  const info = methodInfo(item.method);
  const parts = info.dims.map((dim) => item[dim]).filter((value): value is number => value !== null);
  let text = parts.map(formatQty).join(' × ');
  if (item.method === 'floor_skirting') text += ' × 1.5';
  if (item.method === 'room_walls') text = `محيط (${formatQty(item.length ?? 0)}+${formatQty(item.width ?? 0)})×2 × ${formatQty(item.height ?? 0)}`;
  if (item.method === 'wet_room') text = `${formatQty(item.length ?? 0)}×${formatQty(item.width ?? 0)} + جدران ×${formatQty(item.height ?? 0)}`;
  if (info.repeat && item.repeat !== 1) text += ` × ${formatQty(item.repeat)} مكرر`;
  if (info.deduction && item.deduction > 0) text += ` − ${formatQty(item.deduction)} خصم`;
  return text;
}
