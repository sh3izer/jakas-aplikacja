import { addDays, addMonths, dayTitle, daySubtitle, fromDayKey, monthGrid, toDayKey, weekOf } from '../core/dates';

describe('dates', () => {
  it('round-trips day keys', () => {
    expect(toDayKey(fromDayKey('2026-03-29'))).toBe('2026-03-29');
  });
  it('adds days across month, year and DST boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29'); // DST in Europe
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
  });
  it('adds months clamping the day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
  it('titles relative days in Polish', () => {
    expect(dayTitle('2026-12-11', '2026-12-11')).toBe('Dziś');
    expect(dayTitle('2026-12-10', '2026-12-11')).toBe('Wczoraj');
    expect(dayTitle('2026-12-12', '2026-12-11')).toBe('Jutro');
    expect(dayTitle('2026-12-14', '2026-12-11')).toBe('Poniedziałek');
    expect(daySubtitle('2026-12-11', '2026-12-11')).toBe('11 grudnia');
    expect(daySubtitle('2025-01-02', '2026-12-11')).toBe('2 stycznia 2025');
  });
  it('builds a Monday-first month grid', () => {
    const g = monthGrid('2026-12-11');
    expect(g).toHaveLength(42);
    expect(g[0].key).toBe('2026-11-30'); // Dec 1 2026 is a Tuesday
    expect(g[1]).toEqual({ key: '2026-12-01', inMonth: true });
    expect(g.filter((c) => c.inMonth)).toHaveLength(31);
  });
  it('returns Monday..Sunday week', () => {
    expect(weekOf('2026-12-11')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  });
});
