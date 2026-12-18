/**
 * Error thrown when a backup or restore operation is already in progress.
 */
export class BackupInProgressError extends Error {
  constructor(message = 'Proses backup atau restore lain sedang berjalan') {
    super(message);
    this.name = 'BackupInProgressError';
  }
}

/**
 * Error thrown when a target backup job record cannot be found.
 */
export class BackupNotFoundError extends Error {
  constructor(message = 'Data backup tidak ditemukan') {
    super(message);
    this.name = 'BackupNotFoundError';
  }
}

/**
 * Error thrown when backup/restore input or target state fails validation.
 */
export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}
