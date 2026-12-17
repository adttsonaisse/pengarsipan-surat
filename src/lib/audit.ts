import { db, type Database } from '@/db';
import { auditLogs } from '@/db/schema';

export type AuditLogInput = {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
};

/**
 * Appends an immutable audit trail entry to `audit_logs`.
 */
export async function recordAuditLog(
  input: AuditLogInput,
  executor: Pick<Database, 'insert'> = db
): Promise<void> {
  await executor.insert(auditLogs).values({
    actorUserId: input.actorUserId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    metadata: input.metadata ?? {},
  });
}
