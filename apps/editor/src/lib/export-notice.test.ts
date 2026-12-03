import { describe, expect, it } from 'vitest';
import { progressBar } from './export-notice.ts';

describe('progressBar', () => {
  it('fills a share of the cells', () => {
    expect(progressBar(0, 10)).toBe('░░░░░░░░░░');
    expect(progressBar(0.42, 10)).toBe('████░░░░░░');
    expect(progressBar(0.3, 10)).toBe('███░░░░░░░');
    expect(progressBar(1, 10)).toBe('██████████');
  });
  it('clamps odd values', () => {
    expect(progressBar(-1, 4)).toBe('░░░░');
    expect(progressBar(2, 4)).toBe('████');
    expect(progressBar(NaN, 4)).toBe('░░░░');
  });
  it('has 20 cells by default', () => {
    expect(progressBar(0.5)).toHaveLength(20);
  });
});
