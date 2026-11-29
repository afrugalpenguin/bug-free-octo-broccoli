import { describe, expect, it } from 'vitest';
import { loadPlanFromFiles } from './load-files';
import { activeCycle, daysBetween, defaultSettings, fillTpl, localDate, orderedSlots, slotName, todaySlot } from './slots';

const plan = loadPlanFromFiles();
const defaults = defaultSettings(plan);

describe('today', () => {
  it('the anchor date is week 1, delivery slot', () => {
    expect(todaySlot(plan, defaults, defaults.anchor_date)).toEqual({ week: '1', day: 'fri' });
  });

  it('wraps after 28 days', () => {
    expect(todaySlot(plan, defaults, '2026-09-25')).toEqual({ week: '1', day: 'fri' });
    expect(todaySlot(plan, defaults, '2026-09-24')).toEqual({ week: '4', day: 'thu' });
  });

  // The planner reads this as week 1 thu, a day off, because it subtracts
  // timestamps across the March clock change.
  it('is not shifted by a clock change', () => {
    expect(todaySlot(plan, { ...defaults, anchor_date: '2027-01-01' }, '2027-04-02')).toEqual({ week: '2', day: 'fri' });
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
  });

  it('moving delivery relabels slots but never moves the anchor', () => {
    const s = { ...defaults, delivery_day: 'thu' };
    const t = todaySlot(plan, s, '2026-10-20');
    expect(t).toEqual({ week: '4', day: 'tue' });
    expect(slotName(plan, t.day, s.delivery_day).slice(0, 3)).toBe('Mon');
    expect(s.anchor_date).toBe(defaults.anchor_date);
  });

  it('works out the cycle from the anchor unless pinned', () => {
    expect(activeCycle(plan, defaults, '2026-08-28')).toBe(1);
    expect(activeCycle(plan, defaults, '2026-09-25')).toBe(2);
    expect(activeCycle(plan, defaults, '2026-08-27')).toBe(2);
    expect(activeCycle(plan, { ...defaults, current_cycle: '1' }, '2027-01-01')).toBe(1);
  });

  it('reads the date in London, not the server zone', () => {
    expect(localDate(new Date('2026-06-30T23:30:00Z'))).toBe('2026-07-01');
    expect(localDate(new Date('2026-12-31T23:30:00Z'))).toBe('2026-12-31');
  });
});

describe('templates and order', () => {
  it('fills {{day}} and {{d+N}} from the delivery day', () => {
    expect(fillTpl(plan, '{{d+6}} bag', 'fri')).toBe('Thursday bag');
    expect(fillTpl(plan, "{{day}}'s roast.", 'thu', 'sun')).toBe("Saturday's roast.");
  });

  it('reads Sunday first by default', () => {
    expect(orderedSlots(plan, defaults)).toEqual(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
  });
});
