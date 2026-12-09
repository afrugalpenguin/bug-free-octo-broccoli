// Test support: run the real planner (tools/build.mjs) in a scratch copy and
// read its built page back, so the parity tests compare against what the
// planner actually produces rather than against my reading of it.

import { cpSync, mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = join(process.cwd(), '..');

let cached: string | null = null;

export function plannerPage(): string {
  if (cached) return cached;
  const dir = mkdtempSync(join(tmpdir(), 'planner-'));
  cpSync(join(REPO, 'tools'), join(dir, 'tools'), { recursive: true });
  cpSync(join(REPO, 'data'), join(dir, 'data'), { recursive: true });
  mkdirSync(join(dir, 'docs'));
  execFileSync(process.execPath, [join(dir, 'tools', 'build.mjs')], { cwd: dir, stdio: 'pipe' });
  cached = readFileSync(join(dir, 'docs', 'index.html'), 'utf8');
  return cached;
}

export const unesc = (s: string) => s
  .replace(/<br>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

// The basket for one week and cycle, as {food, qty, label, uses}.
export function plannerBasket(week: string, cycle: number) {
  const html = plannerPage();
  const start = html.indexOf(`<div class="cycle-body" data-group="b${week}" data-cycle="${cycle}"`);
  const end = html.indexOf('<div class="cycle-body"', start + 10);
  const body = html.slice(start, end < 0 ? undefined : end);
  const rows = [...body.matchAll(/<li class="basket-item">([\s\S]*?)<\/li>/g)].map(m => {
    const li = m[1];
    const food = li.match(/data-basket="\d-\d-([^"]+)"/)![1];
    const qty = unesc(li.match(/<span class="qty">([\s\S]*?)<\/span>/)![1]);
    const label = unesc(li.match(/<span class="food">([\s\S]*?)<\/span>/)![1]);
    const usesHtml = li.match(/<div class="uses">([\s\S]*?)<\/div>/)![1];
    const uses = usesHtml.split('<br>').map(unesc);
    return { food, qty, label, uses };
  });
  return rows;
}

// The Saturday cook-through for one week and cycle, flattened to text lines.
export function plannerCookThrough(week: string, cycle: number) {
  const html = plannerPage();
  const start = html.indexOf(`<div class="cycle-body" data-group="s${week}" data-cycle="${cycle}"`);
  const ends = [html.indexOf('<div class="cycle-body"', start + 10), html.indexOf('<div class="subpanel', start)]
    .filter(i => i > 0);
  const body = html.slice(start, Math.min(...ends));
  const lines: string[] = [];
  for (const m of body.matchAll(/<h3>([\s\S]*?)<\/h3>|<h4>([\s\S]*?)<\/h4>|<p class="(?:step-detail|callout)"[^>]*>([\s\S]*?)<\/p>|<div class="split"><h4>([\s\S]*?)<\/h4><ul>([\s\S]*?)<\/ul>/g)) {
    if (m[1] != null) lines.push(`STEP ${unesc(m[1])}`);
    else if (m[2] != null) lines.push(`H4 ${unesc(m[2])}`);
    else if (m[3] != null) lines.push(`P ${unesc(m[3])}`);
    else lines.push(`SPLIT ${unesc(m[4])}: ${[...m[5].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(x => unesc(x[1])).join(' | ')}`);
  }
  const notMade = body.slice(body.indexOf('class="step not-made"'));
  const notMadeLines = [...notMade.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(x => unesc(x[1]));
  return { lines, notMade: notMadeLines };
}
