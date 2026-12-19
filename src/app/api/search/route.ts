import { NextResponse, type NextRequest } from 'next/server';
import {
  getSearchErrorInfo,
  parseSearchQueryParams,
  searchArchives,
} from '@/lib/archive/search';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const params = parseSearchQueryParams(request.nextUrl.searchParams);
    const result = await searchArchives(params);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const mapped = getSearchErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal melakukan pencarian arsip' },
      { status: 500 }
    );
  }
}
