import Link from 'next/link';

const TABS: [string, string][] = [['', 'Menu'], ['/basket', 'Basket'], ['/saturday', 'Saturday'], ['/recipes', 'Recipes']];

export function WeekTabs({ week, current }: { week: string; current: string }) {
  return (
    <nav className="pills" aria-label={`Week ${week}`}>
      {TABS.map(([path, label]) => (
        <Link key={label} href={`/week/${week}${path}`} className="pill" aria-current={current === label ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

export function CyclePills({ base, cycle }: { base: string; cycle: 1 | 2 }) {
  return (
    <nav className="pills" aria-label="Cycle">
      <Link href={`${base}?cycle=1`} className="pill" aria-current={cycle === 1 ? 'page' : undefined}>Cycle 1 - double bags</Link>
      <Link href={`${base}?cycle=2`} className="pill" aria-current={cycle === 2 ? 'page' : undefined}>Cycle 2+ - single bags</Link>
    </nav>
  );
}
