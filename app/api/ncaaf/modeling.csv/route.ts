import {
  getModelingFeatures,
  modelingFeaturesCsv,
} from '@/lib/ncaaf-modeling-sync';

export async function GET() {
  try {
    const rows = await getModelingFeatures() as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      return new Response('', {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="cj-omaha-modeling-features.csv"',
        },
      });
    }
    return new Response(modelingFeaturesCsv(rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="cj-omaha-modeling-features.csv"',
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Failed to export modeling CSV' },
      { status: 500 }
    );
  }
}
