import { describe, expect, it } from 'vitest';
import { withoutGaps } from './element-data.service.js';

describe('withoutGaps', () => {
  it('adds the dates between, from old to new', () => {
    const rows = [
      { key: '2027-02-01', value: 5 },
      { key: '2026-11-01', value: 2 },
    ];
    expect(withoutGaps(rows, 'month', 0)).toEqual({
      groups: [
        { label: 'Nov 2026', value: 2 },
        { label: 'Dec 2026', value: 0 },
        { label: 'Jan 2027', value: 0 },
        { label: 'Feb 2027', value: 5 },
      ],
      more: false,
    });
  });

  it('keeps the latest dates when there are too many', () => {
    const rows = [
      { key: '2026-12-31', value: 1 },
      { key: '1900-01-01', value: null },
    ];
    const { groups, more } = withoutGaps(rows, 'day', null);
    expect(groups).toHaveLength(50);
    expect(groups.at(-1)).toEqual({ label: '31 Dec 2026', value: 1 });
    expect(more).toBe(true);
  });

  it('works without rows', () => {
    expect(withoutGaps([], 'year', 0)).toEqual({ groups: [], more: false });
  });
});
