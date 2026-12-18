import { BackupValidationError } from './errors';

export type PreRestoreSnapshot = {
  id: string;
  buffer: Buffer;
};

export type RestoreSequenceInput = {
  createPreRestoreSnapshot: () => Promise<PreRestoreSnapshot>;
  downloadTargetBackup: () => Promise<Buffer>;
  applySnapshot: (snapshotBuffer: Buffer) => Promise<void>;
};

export type RestoreSequenceResult = {
  preRestoreBackupId: string;
};

/**
 * Error thrown when applying the target snapshot failed. restoreSnapshot is one atomic transaction,
 * so the database is exactly as it was before the attempt; the PRE_RESTORE snapshot is kept for reference.
 */
export class RestoreRolledBackError extends Error {
  readonly preRestoreBackupId: string;

  constructor(
    message = 'Restore gagal dan database telah dikembalikan ke snapshot pra-restore',
    preRestoreBackupId = '',
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = 'RestoreRolledBackError';
    this.preRestoreBackupId = preRestoreBackupId;
  }
}

/**
 * Executes the ordered restore flow: pre-restore snapshot, target download, apply snapshot.
 * A failed apply needs no compensating action (the apply is atomic and leaves the database
 * untouched), and re-applying the pre-restore snapshot would discard writes made by others in
 * the meantime. Validation errors on the target snapshot are rethrown as-is.
 */
export async function executeRestoreSequence(
  input: RestoreSequenceInput
): Promise<RestoreSequenceResult> {
  const preSnapshot = await input.createPreRestoreSnapshot();
  const targetBuffer = await input.downloadTargetBackup();

  try {
    await input.applySnapshot(targetBuffer);
    return { preRestoreBackupId: preSnapshot.id };
  } catch (restoreError) {
    if (restoreError instanceof BackupValidationError) throw restoreError;
    throw new RestoreRolledBackError(
      'Restore gagal dan database telah dikembalikan ke snapshot pra-restore',
      preSnapshot.id,
      { cause: restoreError }
    );
  }
}
