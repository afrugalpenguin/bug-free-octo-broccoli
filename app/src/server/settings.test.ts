import { describe, expect, it } from 'vitest';
import { loadPlanFromFiles } from '@/lib/plan/load-files';
import { defaultSettings } from '@/lib/plan/slots';
import { Invalid } from './plan-store';
import { settingsFromCookie, validateSettings } from './settings';

const plan = loadPlanFromFiles();
const d = defaultSettings(plan);

describe('settingsFromCookie', () => {
  it('falls back to the scaffold defaults with no cookie or a broken one', () => {
    expect(settingsFromCookie(plan, undefined)).toEqual(d);
    expect(settingsFromCookie(plan, '')).toEqual(d);
    expect(settingsFromCookie(plan, '{not json')).toEqual(d);
  });

  it('takes each good field and ignores each bad one', () => {
    const s = settingsFromCookie(plan, JSON.stringify({ delivery_day: 'thu', week_start_day: 'someday', anchor_date: '2026-09-04', current_cycle: '7' }));
    expect(s).toEqual({ ...d, delivery_day: 'thu', anchor_date: '2026-09-04' });
  });

  it('never throws on JSON that is not an object', () => {
    for (const raw of ['null', '1', '"thu"', 'true', '[]', '["thu"]']) {
      expect(settingsFromCookie(plan, raw)).toEqual(d);
    }
  });

  it('ignores fields of the wrong type', () => {
    const s = settingsFromCookie(plan, JSON.stringify({ delivery_day: ['thu'], current_cycle: 1, anchor_date: { y: 2026 }, week_start_day: null }));
    expect(s).toEqual(d);
  });

  it('ignores __proto__ and unknown keys and pollutes nothing', () => {
    const s = settingsFromCookie(plan, '{"__proto__":{"delivery_day":"thu","polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"extra":"x"}');
    expect(s).toEqual(d);
    expect(Object.keys(s).sort()).toEqual(Object.keys(d).sort());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
  });

  it('ignores a field the cookie only inherits', () => {
    const proto = Object.prototype as Record<string, unknown>;
    proto.delivery_day = 'thu';
    try {
      expect(settingsFromCookie(plan, '{}')).toEqual(d);
    } finally {
      delete proto.delivery_day;
    }
  });

  it('refuses an oversized cookie outright', () => {
    const big = JSON.stringify({ delivery_day: 'thu', pad: 'x'.repeat(10_000) });
    expect(settingsFromCookie(plan, big)).toEqual(d);
  });

  it('refuses tampered fields', () => {
    const s = settingsFromCookie(plan, JSON.stringify({
      delivery_day: 'mon',
      week_start_day: 'SUN',
      anchor_date: '2026-02-31',
      current_cycle: 'auto ',
    }));
    expect(s).toEqual(d);
    expect(settingsFromCookie(plan, JSON.stringify({ anchor_date: '2026-09-04T00:00:00Z' }))).toEqual(d);
    expect(settingsFromCookie(plan, JSON.stringify({ anchor_date: '+02026-09-04' }))).toEqual(d);
  });
});

describe('validateSettings', () => {
  it('refuses each kind of nonsense', () => {
    expect(() => validateSettings(plan, { ...d, delivery_day: 'mon' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, current_cycle: '3' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, anchor_date: '2026-13-45' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, anchor_date: '2026-02-31' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, week_start_day: 'someday' })).toThrow(Invalid);
    expect(() => validateSettings(plan, d)).not.toThrow();
  });

  it('accepts a real leap day', () => {
    expect(() => validateSettings(plan, { ...d, anchor_date: '2028-02-29' })).not.toThrow();
    expect(() => validateSettings(plan, { ...d, anchor_date: '2027-02-29' })).toThrow(Invalid);
  });

  it('refuses a missing or non-string field', () => {
    const missing: Partial<typeof d> = { ...d };
    delete missing.anchor_date;
    expect(() => validateSettings(plan, missing as typeof d)).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, current_cycle: 1 } as unknown as typeof d)).toThrow(Invalid);
  });
});
