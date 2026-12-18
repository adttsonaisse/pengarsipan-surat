import type { UserRole } from '@/db/schema';

/**
 * Error thrown when an admin update would leave the system without any active `ADMIN` account.
 */
export class LastAdminGuardError extends Error {
  constructor(
    message: string = 'Minimal harus ada satu Administrator aktif'
  ) {
    super(message);
    this.name = 'LastAdminGuardError';
  }
}

export type LastAdminCheckInput = {
  targetWasActiveAdmin: boolean;
  remainingActiveAdmins: number;
  nextRole: UserRole;
  nextIsActive: boolean;
};

/**
 * Blocks demoting or deactivating the sole remaining active Administrator.
 */
export function assertNotRemovingLastAdmin(input: LastAdminCheckInput): void {
  const willRemainActiveAdmin =
    input.nextRole === 'ADMIN' && input.nextIsActive;

  if (
    input.targetWasActiveAdmin &&
    input.remainingActiveAdmins <= 1 &&
    !willRemainActiveAdmin
  ) {
    throw new LastAdminGuardError('Minimal harus ada satu Administrator aktif');
  }
}
