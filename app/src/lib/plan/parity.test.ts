// Parity with the planner. Every number and line the engine produces on the
// unswapped plan must match what tools/calc.mjs and tools/build.mjs produce
// from the same data/. If one of these fails, the port has drifted.

import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPlanFromFiles } from './load-files';
import { macroLine, lunchboxDayLine, weekdayAverageLine, perPortion } from './macros';
import { basketByAisle } from './basket';
import { cookThrough } from './cook';
import { plannerBasket, plannerCookThrough } from './planner';
import { WEEKS, type Cycle } from './types';

const plan = loadPlanFromFiles();
const calc = await import(pathToFileURL(join(process.cwd(), '..', 'tools', 'calc.mjs')).href);

describe('macros match calc.mjs', () => {
  const ids = Object.keys(plan.recipes);

  it('has every recipe', () => {
    expect(ids.length).toBeGreaterThan(80);
  });

  it.each(ids)('%s', id => {
    expect(macroLine(plan, id)).toBe(calc.macroLine(id));
    if (!plan.recipes[id].alias && (plan.recipes[id].ingredients?.length || plan.recipes[id].from?.length)) {
      const mine = perPortion(plan, id), theirs = calc.perPortion(id);
      for (const k of Object.keys(theirs)) expect(mine[k as keyof typeof mine]).toBeCloseTo(theirs[k], 9);
    }
  });

  it.each(WEEKS)('week %s weekday average and lunch boxes', week => {
    expect(weekdayAverageLine(plan, week)).toBe(calc.weekdayAverageLine(week));
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) {
      expect(lunchboxDayLine(plan, week, d)).toBe(calc.lunchboxDayLine(week, d));
    }
  });
});

const cases = WEEKS.flatMap(w => [1, 2].map(c => [w, c] as [string, Cycle]));

describe('basket matches build.mjs', () => {
  it.each(cases)('week %s cycle %s', (week, cycle) => {
    const mine = basketByAisle(plan, week, cycle).flatMap(a =>
      a.rows.map(r => ({ food: r.food, qty: r.qty, label: r.label, uses: r.uses })));
    const theirs = plannerBasket(week, cycle);
    expect(theirs.length).toBeGreaterThan(50);
    expect(mine).toEqual(theirs);
  });
});

describe('Saturday cook-through matches build.mjs', () => {
  it.each(cases)('week %s cycle %s', (week, cycle) => {
    const { steps, notMade } = cookThrough(plan, week, cycle, 'fri');
    const lines: string[] = [];
    for (const s of steps) {
      lines.push(`STEP ${s.n}${s.title}`);
      if (s.detail) lines.push(`P ${s.detail}`);
      for (const r of s.recipes) {
        const serves = plan.recipes[r.id].serves;
        lines.push(`H4 ${r.heading}${serves ? ` Serves ${serves}` : ''}`);
        if (r.callout) lines.push(`P ${r.callout}`);
      }
      if (s.finishers) lines.push('H4 Finishers, added on the day');
      for (const sp of s.splits ?? []) lines.push(`SPLIT ${sp.recipe}: ${sp.lines.join(' | ')}`);
      if (s.nightBefore) lines.push(`H4 ${s.nightBefore.recipe}`, `P ${s.nightBefore.text}`);
    }
    lines.push('STEP Not made tonight', 'P Still to do during the week.');
    const theirs = plannerCookThrough(week, cycle);
    expect(theirs.lines.length).toBeGreaterThan(30);
    expect(lines.map(l => l.replace(/\s+/g, ' ').trim())).toEqual(theirs.lines);
    expect(notMade).toEqual(theirs.notMade);
  });
});
