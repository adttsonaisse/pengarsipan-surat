import { describe, it, expect } from 'vitest';
import { parseBootstrapEnv } from '@/lib/bootstrap-config';

const ok = {
  BOOTSTRAP_ADMIN_EMAIL: ' Admin@Instansi.go.id ',
  BOOTSTRAP_ADMIN_PASSWORD: 'a-long-passphrase-1',
};

describe('parseBootstrapEnv', () => {
  it('normalizes email and defaults the name', () => {
    expect(parseBootstrapEnv(ok)).toEqual({
      email: 'admin@instansi.go.id',
      password: 'a-long-passphrase-1',
      fullName: 'Administrator Sistem',
    });
  });

  it('uses BOOTSTRAP_ADMIN_NAME when given', () => {
    expect(
      parseBootstrapEnv({ ...ok, BOOTSTRAP_ADMIN_NAME: ' Budi ' }).fullName
    ).toBe('Budi');
  });

  it('requires email and password', () => {
    expect(() => parseBootstrapEnv({})).toThrow(
      /BOOTSTRAP_ADMIN_EMAIL is required.*BOOTSTRAP_ADMIN_PASSWORD is required/
    );
  });

  it('rejects invalid email', () => {
    expect(() =>
      parseBootstrapEnv({ ...ok, BOOTSTRAP_ADMIN_EMAIL: 'not-an-email' })
    ).toThrow(/valid email/);
  });

  it('rejects passwords shorter than 12 characters', () => {
    expect(() =>
      parseBootstrapEnv({ ...ok, BOOTSTRAP_ADMIN_PASSWORD: 'short-pass1' })
    ).toThrow(/at least 12/);
    expect(
      parseBootstrapEnv({ ...ok, BOOTSTRAP_ADMIN_PASSWORD: '123456789012' }).password
    ).toHaveLength(12);
  });
});
