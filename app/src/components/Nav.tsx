'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS: [string, string][] = [
  ['/', 'Today'],
  ['/week/1', 'Week 1'],
  ['/week/2', 'Week 2'],
  ['/week/3', 'Week 3'],
  ['/week/4', 'Week 4'],
  ['/bank', 'Recipe bank'],
  ['/recipes/new', 'Add a recipe'],
  ['/settings', 'Settings'],
];

export function Nav() {
  const path = usePathname();
  const current = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  return (
    <nav className="nav" aria-label="Main">
      <div className="nav-inner">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={current(href) ? 'page' : undefined}>{label}</Link>
        ))}
      </div>
    </nav>
  );
}
