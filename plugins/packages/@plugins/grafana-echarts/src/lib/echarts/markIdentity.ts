import { type EChartsType } from 'lib/echarts/echarts';

/**
 * Finds a mark again after an option with `notMerge`. The new option can have the marks in a different order, so the
 * index alone can give a different mark. The series data is not in the public API, thus each step is checked at run time.
 * https://github.com/apache/echarts/blob/master/src/data/SeriesData.ts
 */

export interface MarkAddress {
  seriesIndex?: number;
  dataIndex?: number;
  dataType?: string;
}

function callMethod(owner: unknown, name: string, ...args: unknown[]): unknown {
  if (typeof owner !== 'object' || owner === null) {
    return undefined;
  }
  const method: unknown = Reflect.get(owner, name);
  return typeof method === 'function' ? Reflect.apply(method, owner, args) : undefined;
}

function getSeriesData(chart: EChartsType, { seriesIndex, dataType }: MarkAddress): unknown {
  const series =
    seriesIndex == null ? undefined : callMethod(callMethod(chart, 'getModel'), 'getSeriesByIndex', seriesIndex);
  return callMethod(series, 'getData', dataType);
}

/** The name of the mark in the series data. `undefined` when the chart does not have the mark. */
export function getMarkName(chart: EChartsType, mark: MarkAddress): string | undefined {
  const data = getSeriesData(chart, mark);
  const count = callMethod(data, 'count');
  if (mark.dataIndex == null || typeof count !== 'number' || mark.dataIndex >= count) {
    return undefined;
  }
  const name = callMethod(data, 'getName', mark.dataIndex);
  return typeof name === 'string' ? name : undefined;
}

/** The mark with this name: the one at the same index, or else the first one. `null` when no mark has the name. */
export function findMark<T extends MarkAddress>(chart: EChartsType, mark: T, name: string | undefined): T | null {
  const current = getMarkName(chart, mark);
  if (current !== undefined && (name === undefined || current === name)) {
    return mark;
  }
  const index = name ? callMethod(getSeriesData(chart, mark), 'indexOfName', name) : undefined;
  return typeof index === 'number' && index >= 0 ? { ...mark, dataIndex: index } : null;
}
