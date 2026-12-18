import { asc } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { departments } from '@/db/schema';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const rows = await db
      .select({
        id: departments.id,
        name: departments.name,
        picName: departments.picName,
      })
      .from(departments)
      .orderBy(asc(departments.name));

    return NextResponse.json({ departments: rows }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Gagal memuat daftar bagian' },
      { status: 500 }
    );
  }
}
