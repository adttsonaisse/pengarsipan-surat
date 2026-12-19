import { NextResponse, type NextRequest } from 'next/server';
import {
  buildLettersExcelBuffer,
  getExportDateStamp,
  mapLetterItemsToExportRows,
} from '@/lib/archive/excel-export';
import {
  getLetterErrorInfo,
  listLettersForExport,
  parseLetterFilterParams,
} from '@/lib/archive/letters';
import { requireApiSession } from '@/lib/auth/rbac';

const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU', 'PIMPINAN']);
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const filter = parseLetterFilterParams(request.nextUrl.searchParams);
    const items = await listLettersForExport({
      letterType: filter.letterType,
      q: filter.q,
      categoryId: filter.categoryId,
      dateFrom: filter.dateFrom,
      dateTo: filter.dateTo,
    });

    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Tidak ada data untuk diekspor' },
        { status: 400 }
      );
    }

    const exportRows = mapLetterItemsToExportRows(items);
    const buffer = await buildLettersExcelBuffer(exportRows);
    const body = new Uint8Array(buffer);
    const filename = `arsip-surat-${filter.letterType.toLowerCase()}-${getExportDateStamp()}.xlsx`;

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': XLSX_MIME_TYPE,
        'Content-Length': String(body.byteLength),
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const mapped = getLetterErrorInfo(error);
    if (mapped) {
      return NextResponse.json({ error: mapped.message }, { status: mapped.status });
    }
    return NextResponse.json(
      { error: 'Gagal mengekspor data arsip surat' },
      { status: 500 }
    );
  }
}
