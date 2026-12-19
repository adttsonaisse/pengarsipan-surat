import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getSettingsErrorInfo,
  getSystemSettings,
  updateSystemSettings,
} from '@/lib/settings/service';
import { updateSettingsSchema } from '@/lib/settings/validation';

export async function GET() {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const settings = await getSystemSettings();
    return NextResponse.json({ settings }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Gagal memuat pengaturan sistem' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid' },
      { status: 400 }
    );
  }

  const parsed = updateSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? 'Data pengaturan tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const settings = await updateSystemSettings(parsed.data, auth.user.id);
    return NextResponse.json({ settings }, { status: 200 });
  } catch (error) {
    const mapped = getSettingsErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal menyimpan pengaturan sistem' },
      { status: 500 }
    );
  }
}
