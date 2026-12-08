import { describe, expect, it } from 'vitest';
import { oneParam } from './search-params';

describe('oneParam', () => {
  it('passes a single value through', () => {
    expect(oneParam('chilli')).toBe('chilli');
    expect(oneParam('')).toBe('');
  });

  it('takes the first of a repeated param', () => {
    expect(oneParam(['a', 'b'])).toBe('a');
  });

  it('treats a missing or empty one as absent', () => {
    expect(oneParam(undefined)).toBeUndefined();
    expect(oneParam([])).toBeUndefined();
  });
});
