export const BOOTSTRAP_MIN_PASSWORD_LENGTH = 12;
export const BOOTSTRAP_MAX_PASSWORD_LENGTH = 128;
export const BOOTSTRAP_BCRYPT_COST = 10;

export type BootstrapAdminConfig = {
  email: string;
  password: string;
  fullName: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validates BOOTSTRAP_ADMIN_* env vars. Throws an Error listing every problem. */
export function parseBootstrapEnv(
  env: Record<string, string | undefined>
): BootstrapAdminConfig {
  const problems: string[] = [];
  const email = (env.BOOTSTRAP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
  const fullName =
    (env.BOOTSTRAP_ADMIN_NAME ?? '').trim() || 'Administrator Sistem';

  if (!email) {
    problems.push('BOOTSTRAP_ADMIN_EMAIL is required');
  } else if (!EMAIL_PATTERN.test(email) || email.length > 255) {
    problems.push('BOOTSTRAP_ADMIN_EMAIL is not a valid email address');
  }
  if (!password) {
    problems.push('BOOTSTRAP_ADMIN_PASSWORD is required');
  } else if (password.length < BOOTSTRAP_MIN_PASSWORD_LENGTH) {
    problems.push(
      `BOOTSTRAP_ADMIN_PASSWORD must be at least ${BOOTSTRAP_MIN_PASSWORD_LENGTH} characters`
    );
  } else if (password.length > BOOTSTRAP_MAX_PASSWORD_LENGTH) {
    problems.push(
      `BOOTSTRAP_ADMIN_PASSWORD must be at most ${BOOTSTRAP_MAX_PASSWORD_LENGTH} characters`
    );
  }
  if (fullName.length > 255) {
    problems.push('BOOTSTRAP_ADMIN_NAME is too long (max 255)');
  }

  if (problems.length > 0) {
    throw new Error(problems.join('; '));
  }
  return { email, password, fullName };
}
