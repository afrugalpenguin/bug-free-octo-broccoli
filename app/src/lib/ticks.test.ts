import { describe, expect, it } from 'vitest';
import { parseTicks, ticksKey, toggleTick } from './ticks';

describe('ticks', () => {
  it('has one key per week and cycle', () => {
    expect(ticksKey('2', 1)).toBe('fd-ticks:2:1');
  });

  it('keeps the two cycles of a week apart', () => {
    expect(ticksKey('2', 1)).not.toBe(ticksKey('2', 2));
  });

  it('parses what it wrote, and nothing from junk', () => {
    expect([...parseTicks(JSON.stringify(['egg', 'pepper']))]).toEqual(['egg', 'pepper']);
    expect(parseTicks(null).size).toBe(0);
    expect(parseTicks('{oops').size).toBe(0);
    expect(parseTicks('"egg"').size).toBe(0);
  });

  it('drops anything in the list that is not a string', () => {
    expect([...parseTicks(JSON.stringify(['egg', 3, null, { a: 1 }, ['x'], 'pepper']))]).toEqual(['egg', 'pepper']);
    expect(parseTicks('null').size).toBe(0);
    expect(parseTicks('{"egg":true}').size).toBe(0);
  });

  it('toggles a food on and off', () => {
    const on = toggleTick(null, 'egg');
    expect([...parseTicks(on)]).toEqual(['egg']);
    expect([...parseTicks(toggleTick(on, 'egg'))]).toEqual([]);
  });

  it('toggles cleanly over junk', () => {
    expect([...parseTicks(toggleTick('{oops', 'egg'))]).toEqual(['egg']);
  });
});
