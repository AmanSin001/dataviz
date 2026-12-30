import { type DataFrame, FieldType, toDataFrame } from '@grafana/data';
import { act, fireEvent, render } from '@testing-library/react';
import { type EChartsType } from 'echarts';
import { type SeriesType } from 'editor/types';
import { type ChartFamily } from 'lib/echarts/charts/autoSeriesType';
import { getChart } from 'test/canvas';
import { defaultTimeRange, getComponent, height, waitForFinished, width } from 'test/panel';
import { edgesFrame, nodesFrame } from 'test/relations';
import { asPipelineWould } from 'test/relationsCanvas';
import { clickAt, dispatch, DISPATCH_SETTLE_MS, tooltipText } from 'test/tooltipPointer';
import { type PanelOptions } from 'types';

interface Mark {
  hoverState?: number;
}
const DIMMED = 1;
const EMPHASIS = 2;

/** The hover states of the drawn marks that are not in the normal state. */
const states = (chart: EChartsType) => {
  chart.getZr().flush();
  const found: number[] = [];
  chart.getZr().storage.traverse((el) => {
    const { hoverState = 0 } = el as Mark;
    if (hoverState !== 0) {
      found.push(hoverState);
    }
  });
  return found;
};
const isFaded = (chart: EChartsType) => states(chart).includes(DIMMED) && states(chart).includes(EMPHASIS);

const relations = () => asPipelineWould([nodesFrame, edgesFrame]);
const table = (offset = 0, names = ['a', 'b', 'c']) =>
  toDataFrame({
    fields: [
      { name: 'service', type: FieldType.string, values: names },
      ...['p50', 'p95', 'p99'].map((name, column) => ({
        name,
        type: FieldType.number,
        values: names.map((_, row) => 3 + ((row * 2 + column * (row + 1)) % 5) + offset),
      })),
    ],
  });
const tree = () =>
  toDataFrame({
    fields: [
      { name: 'region', type: FieldType.string, values: ['EU', 'EU', 'US'] },
      { name: 'country', type: FieldType.string, values: ['DE', 'FR', 'NY'] },
      { name: 'value', type: FieldType.number, values: [3, 2, 4] },
    ],
  });
const from = defaultTimeRange.from.valueOf();
const times = [0, 1, 2, 3].map((n) => from + (n * (defaultTimeRange.to.valueOf() - from)) / 3);
const river = () =>
  toDataFrame({
    fields: [
      { name: 'time', type: FieldType.time, values: times },
      { name: 'api', type: FieldType.number, values: [4, 6, 5, 4] },
      { name: 'db', type: FieldType.number, values: [3, 5, 6, 4] },
    ],
  });

interface Case {
  seriesType: SeriesType;
  family: ChartFamily;
  frames: () => DataFrame[];
  options?: Partial<PanelOptions>;
}
const parallelPanel: Case = { seriesType: 'parallel', family: 'multivariate', frames: () => [table()] };
const CASES: Array<[string, Case]> = [
  ['force graph', { seriesType: 'graph', family: 'relations', frames: relations }],
  [
    'circular graph',
    { seriesType: 'graph', family: 'relations', frames: relations, options: { relationsLayout: 'circular' } },
  ],
  [
    'fixed graph',
    { seriesType: 'graph', family: 'relations', frames: relations, options: { relationsLayout: 'none' } },
  ],
  ['chord', { seriesType: 'chord', family: 'relations', frames: relations }],
  ['sankey', { seriesType: 'sankey', family: 'relations', frames: relations }],
  ['radar', { seriesType: 'radar', family: 'multivariate', frames: () => [table()] }],
  ['parallel', parallelPanel],
  ['sunburst', { seriesType: 'sunburst', family: 'hierarchy', frames: () => [tree()] }],
  [
    'river stream',
    {
      seriesType: 'themeRiver',
      family: 'stream',
      frames: () => [river()],
      options: { editorMode: 'advanced', streamEmphasisFocus: 'self' },
    },
  ],
  [
    'bubble stream',
    {
      seriesType: 'themeRiver',
      family: 'stream',
      frames: () => [river()],
      options: { editorMode: 'advanced', streamChartType: 'bubble', streamEmphasisFocus: 'self' },
    },
  ],
  [
    'pie',
    {
      seriesType: 'pie',
      family: 'part-to-whole',
      frames: () => [river()],
      options: { editorMode: 'advanced', emphasisFocus: 'self' },
    },
  ],
];

const settle = () => new Promise((resolve) => setTimeout(resolve, DISPATCH_SETTLE_MS));

const renderCase = async ({ seriesType, family, frames, options }: Case) => {
  const ui = (data: DataFrame[]) =>
    getComponent(data, seriesType, { animation: { enabled: false }, ...options }, undefined, {}, family);
  const { container, rerender } = render(ui(frames()));
  const chart = getChart(container).chart!;
  await waitForFinished(chart);
  const refresh = async (data = frames()) => {
    rerender(ui(data));
    await act(settle);
  };
  return { chart, refresh };
};

/** Moves the pointer over the plot until a mark fades the others. */
const hoverMark = async (chart: EChartsType): Promise<[number, number]> => {
  const tried = new Set<unknown>();
  for (let y = 10; y < height; y += 8) {
    for (let x = 10; x < width; x += 8) {
      const { target } = chart.getZr().handler.findHover(x, y);
      if (target && !tried.has(target)) {
        tried.add(target);
        await dispatch(chart, 'mousemove', x, y);
        if (isFaded(chart)) {
          return [x, y];
        }
      }
    }
  }
  throw new Error('No mark fades the others');
};

describe('emphasis after new data', () => {
  it.each(CASES)('keeps the hovered mark of a %s, and restores all marks when the pointer leaves', async (_, panel) => {
    const { chart, refresh } = await renderCase(panel);
    await hoverMark(chart);
    const before = states(chart).sort();
    await refresh();
    await refresh();
    expect(states(chart).sort()).toEqual(before);

    await dispatch(chart, 'mouseout', -1, -1);
    expect(states(chart)).toEqual([]);
  });

  it.each(CASES)('restores all marks of a %s when the pointer moves to an empty place', async (_, panel) => {
    const { chart, refresh } = await renderCase(panel);
    await hoverMark(chart);
    await refresh();
    await dispatch(chart, 'mousemove', 1, 1);
    expect(states(chart)).toEqual([]);
  });

  it.each(CASES)('keeps the pinned mark of a %s until the tooltip closes', async (_, panel) => {
    const { chart, refresh } = await renderCase(panel);
    const point = await hoverMark(chart);
    await clickAt(chart, ...point);
    expect(tooltipText()).not.toBe('');
    await refresh();
    await dispatch(chart, 'mouseout', -1, -1);
    expect(isFaded(chart)).toBe(true);
    await refresh();
    expect(isFaded(chart)).toBe(true);

    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' });
      await settle();
    });
    expect(states(chart)).toEqual([]);
  });

  it('restores all marks when the new data does not have the hovered mark', async () => {
    const { chart, refresh } = await renderCase(parallelPanel);
    await hoverMark(chart);
    await refresh([table(0, ['x', 'y'])]);
    await dispatch(chart, 'mouseout', -1, -1);
    expect(states(chart)).toEqual([]);
  });
});
