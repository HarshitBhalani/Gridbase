import { newId } from './id.js';

describe('newId', () => {
  it('uses the prefix and safe characters', () => {
    expect(newId('base')).toMatch(/^base_[0-9a-z]{16}$/);
  });

  it('does not repeat', () => {
    expect(new Set(Array.from({ length: 1000 }, () => newId('tbl'))).size).toBe(1000);
  });
});
