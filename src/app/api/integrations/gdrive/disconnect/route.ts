import { NextResponse } from 'next/server';
import { db } from '@/db';
import { systemSettings } from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { requireApiSession } from '@/lib/auth/rbac';

const DEFAULT_SETTINGS_ID = 'default';

export async function POST() {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  const now = new Date();
  await db
    .insert(systemSettings)
    .values({
      id: DEFAULT_SETTINGS_ID,
      gdriveConnected: false,
      gdriveAccountEmail: null,
      gdriveRefreshTokenEnc: null,
      gdriveAccessTokenEnc: null,
      gdriveTokenExpiresAt: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: systemSettings.id,
      set: {
        gdriveConnected: false,
        gdriveAccountEmail: null,
        gdriveRefreshTokenEnc: null,
        gdriveAccessTokenEnc: null,
        gdriveTokenExpiresAt: null,
        updatedAt: now,
      },
    });

  await recordAuditLog({
    actorUserId: auth.user.id,
    action: 'GDRIVE_DISCONNECTED',
    entityType: 'system_settings',
    entityId: DEFAULT_SETTINGS_ID,
  });

  return NextResponse.json({ ok: true, connected: false }, { status: 200 });
}
