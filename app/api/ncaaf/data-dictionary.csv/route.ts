import { dataDictionaryCsv } from '@/lib/data-dictionary';

export async function GET() {
  return new Response(dataDictionaryCsv(), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="cj-omaha-data-dictionary.csv"',
    },
  });
}
