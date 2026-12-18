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
 * Error thrown when target restore fails and the database has been rolled back to the pre-restore snapshot.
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
 * Error thrown when both target restore and automatic pre-restore rollback fail.
 */
export class RestoreRollbackFailedError extends Error {
  readonly preRestoreBackupId: string;

  constructor(
    message = 'Restore gagal dan rollback ke snapshot pra-restore juga gagal',
    preRestoreBackupId = '',
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = 'RestoreRollbackFailedError';
    this.preRestoreBackupId = preRestoreBackupId;
  }
}

/**
 * Executes the ordered restore flow: pre-restore snapshot, target download, apply snapshot, and automatic rollback on failure.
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
    try {
      await input.applySnapshot(preSnapshot.buffer);
    } catch (rollbackError) {
      throw new RestoreRollbackFailedError(
        'Restore gagal dan rollback ke snapshot pra-restore juga gagal',
        preSnapshot.id,
        { cause: rollbackError }
      );
    }

    throw new RestoreRolledBackError(
      'Restore gagal dan database telah dikembalikan ke snapshot pra-restore',
      preSnapshot.id,
      { cause: restoreError }
    );
  }
}
