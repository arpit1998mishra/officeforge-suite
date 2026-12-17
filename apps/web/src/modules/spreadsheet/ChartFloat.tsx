/**
 * OfficeForge Suite - charts that float on the grid and follow their source range
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { engine } from './univer';

export const CHART_COMPONENT = 'officeforge-chart';

export type ChartType = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter' | 'waterfall' | 'combo';

export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: 'column', label: 'Column' },
  { id: 'bar', label: 'Bar' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Pie' },
  { id: 'donut', label: 'Donut' },
  { id: 'scatter', label: 'Scatter' },
  { id: 'waterfall', label: 'Waterfall' },
  { id: 'combo', label: 'Combo (column + line)' },
];

/** Saved with the workbook snapshot, so it must stay plain JSON. */
export interface ChartSpec {
  type: ChartType;
  title: string;
  sheetId: string;
  /** A1 notation of the source data: first row = series names, first column = categories. */
  range: string;
  trendline: boolean;
  [key: string]: string | boolean;
}

const PALETTE = ['#e23a06', '#0f766e', '#2563eb', '#a16207', '#7c3aed', '#be185d', '#475569', '#15803d'];

interface Table {
  categories: string[];
  series: { name: string; values: number[] }[];
}

function readTable(spec: ChartSpec): Table | null {
  const sheet = engine().api.getActiveWorkbook()?.getSheetBySheetId(spec.sheetId);
  if (!sheet) return null;
  const grid = sheet.getRange(spec.range).getValues();
  if (grid.length < 2 || grid[0].length < 2) return null;
  const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
  return {
    categories: grid.slice(1).map((r) => String(r[0] ?? '')),
    series: grid[0].slice(1).map((name, i) => ({
      name: String(name ?? `Series ${i + 1}`),
      values: grid.slice(1).map((r) => num(r[i + 1])),
    })),
  };
}

/** Least-squares line through (index, value). */
function trend(values: number[]): number[] {
  const n = values.length;
  const mx = (n - 1) / 2;
  const my = values.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  values.forEach((y, x) => {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
  });
  const slope = sxx === 0 ? 0 : sxy / sxx;
  return values.map((_, x) => my + slope * (x - mx));
}

function buildOption(spec: ChartSpec, t: Table, dark: boolean): echarts.EChartsOption {
  const text = dark ? '#eceae5' : '#1a1917';
  const axisLine = dark ? '#55514a' : '#bdb9af';
  const base: echarts.EChartsOption = {
    color: PALETTE,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: 'IBM Plex Sans, sans-serif', color: text },
    title: { text: spec.title, left: 'center', top: 6, textStyle: { fontSize: 14, color: text } },
    tooltip: { trigger: spec.type === 'pie' || spec.type === 'donut' ? 'item' : 'axis' },
    legend: { bottom: 4, textStyle: { color: text }, show: t.series.length > 1 || spec.type === 'pie' || spec.type === 'donut' },
    grid: { left: 48, right: 20, top: spec.title ? 40 : 20, bottom: 52 },
  };
  const category = { type: 'category' as const, data: t.categories, axisLine: { lineStyle: { color: axisLine } } };
  const value = { type: 'value' as const, splitLine: { lineStyle: { color: dark ? '#3d3a35' : '#eceae5' } } };

  if (spec.type === 'pie' || spec.type === 'donut') {
    const s = t.series[0];
    return {
      ...base,
      series: [
        {
          type: 'pie',
          radius: spec.type === 'donut' ? ['42%', '68%'] : '68%',
          center: ['50%', '50%'],
          data: t.categories.map((name, i) => ({ name, value: s.values[i] })),
          label: { color: text },
        },
      ],
    };
  }

  if (spec.type === 'scatter') {
    // First column is X, every other column is a Y series.
    const xs = t.categories.map(Number);
    return {
      ...base,
      xAxis: { type: 'value', axisLine: { lineStyle: { color: axisLine } } },
      yAxis: value,
      series: t.series.flatMap((s) => {
        const points = s.values.map((y, i) => [xs[i], y]);
        const out: echarts.SeriesOption[] = [{ type: 'scatter', name: s.name, data: points, symbolSize: 9 }];
        if (spec.trendline && points.length > 1) {
          const sorted = [...points].sort((a, b) => a[0] - b[0]);
          const n = sorted.length;
          const mx = sorted.reduce((a, p) => a + p[0], 0) / n;
          const my = sorted.reduce((a, p) => a + p[1], 0) / n;
          const sxx = sorted.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
          const slope = sxx === 0 ? 0 : sorted.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / sxx;
          const at = (x: number) => [x, my + slope * (x - mx)];
          out.push({
            type: 'line', name: `${s.name} trend`, data: [at(sorted[0][0]), at(sorted[n - 1][0])],
            symbol: 'none', lineStyle: { type: 'dashed', width: 2 },
          });
        }
        return out;
      }),
    };
  }

  if (spec.type === 'waterfall') {
    const s = t.series[0];
    let running = 0;
    const offsets: number[] = [];
    const ups: (number | string)[] = [];
    const downs: (number | string)[] = [];
    s.values.forEach((v) => {
      offsets.push(v >= 0 ? running : running + v);
      ups.push(v >= 0 ? v : '-');
      downs.push(v < 0 ? -v : '-');
      running += v;
    });
    return {
      ...base,
      legend: { show: false },
      xAxis: category,
      yAxis: value,
      series: [
        { type: 'bar', stack: 'w', silent: true, itemStyle: { color: 'transparent' }, data: offsets },
        { type: 'bar', stack: 'w', name: 'Increase', itemStyle: { color: '#15803d' }, data: ups },
        { type: 'bar', stack: 'w', name: 'Decrease', itemStyle: { color: '#c62308' }, data: downs },
      ],
    };
  }

  const horizontal = spec.type === 'bar';
  const series: echarts.SeriesOption[] = t.series.map((s, i) => {
    if (spec.type === 'line') return { type: 'line', name: s.name, data: s.values, smooth: false };
    if (spec.type === 'area') return { type: 'line', name: s.name, data: s.values, areaStyle: { opacity: 0.25 } };
    if (spec.type === 'combo' && i > 0) return { type: 'line', name: s.name, data: s.values };
    return { type: 'bar', name: s.name, data: s.values };
  });
  if (spec.trendline) {
    t.series.forEach((s) => {
      if (s.values.length > 1) {
        series.push({
          type: 'line', name: `${s.name} trend`, data: trend(s.values),
          symbol: 'none', lineStyle: { type: 'dashed', width: 2 },
        });
      }
    });
  }
  return { ...base, xAxis: horizontal ? value : category, yAxis: horizontal ? category : value, series };
}

/** Rendered by Univer inside a movable, resizable frame above the grid. */
export function ChartFloat({ data }: { data?: ChartSpec }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current || !data) return;
    const dark = document.documentElement.classList.contains('dark');
    const chart = echarts.init(host.current);
    const draw = () => {
      const table = readTable(data);
      if (table) chart.setOption(buildOption(data, table, dark), true);
    };
    draw();

    // Redraw when cells change, debounced so typing stays smooth.
    let timer: ReturnType<typeof setTimeout>;
    const sub = engine().api.getActiveWorkbook()?.onCommandExecuted((cmd) => {
      if (cmd.id.includes('mutation')) {
        clearTimeout(timer);
        timer = setTimeout(draw, 250);
      }
    });
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(host.current);
    return () => {
      clearTimeout(timer);
      sub?.dispose();
      ro.disconnect();
      chart.dispose();
    };
  }, [data]);

  return (
    <div
      ref={host}
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        borderRadius: 6,
        border: '1px solid var(--color-ink-300)',
        background: document.documentElement.classList.contains('dark') ? '#1a1917' : '#ffffff',
      }}
    />
  );
}
