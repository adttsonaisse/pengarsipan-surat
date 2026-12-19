import { describe, it, expect } from 'vitest';
import { createDb } from '@/db';

describe('db factory', () => {
  it('throws when DATABASE_URL is missing', () => {
    expect(() => createDb('')).toThrow('DATABASE_URL is required');
  });
});
