import {
  asyncBufferFromUrl,
  parquetMetadataAsync,
  parquetRead,
  parquetSchema,
} from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import type { ParquetRecord } from '@/lib/nfl/types';

export async function readNflParquet(
  url: string,
  columns: readonly string[],
  filterSeason?: number,
  fetchImpl: typeof fetch = fetch,
) {
  const file = await asyncBufferFromUrl({ url, fetch: fetchImpl });
  const metadata = await parquetMetadataAsync(file);
  const available = new Set(
    parquetSchema(metadata).children.map((child) => String(child.element.name))
  );
  const selected = columns.filter((column) => available.has(column));
  if (selected.length === 0) {
    throw new Error(`None of the requested columns are present in ${url}`);
  }
  const rows: ParquetRecord[] = [];
  await parquetRead({
    file,
    metadata,
    columns: selected,
    compressors,
    filter: filterSeason !== undefined && available.has('season')
      ? { season: { $eq: filterSeason } }
      : undefined,
    filterStrict: false,
    rowFormat: 'object',
    onComplete: (records) => {
      for (const record of records) rows.push(record);
    },
  });
  return rows;
}
