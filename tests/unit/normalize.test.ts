import { describe, it, expect } from 'vitest';
import { normalizeLabel } from '@/lib/normalize';

describe('normalizeLabel', () => {
  it('trims, collapses whitespace, and lowercases Indonesian labels', () => {
    expect(normalizeLabel('  Nota   Dinas ')).toBe('nota dinas');
    expect(normalizeLabel('NOTA DINAS')).toBe('nota dinas');
  });
});
