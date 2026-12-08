import Link from 'next/link';
import { Nav } from '@/components/Nav';
import { pageContext } from '@/server/context';
import { slotName } from '@/lib/plan/slots';

// Everything here is per person and per request. I also need this so the
// build never prerenders these pages, which would mean contacting GitHub
// from the build.
export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { plan, settings, todaySlot } = await pageContext();
  const label = `${slotName(plan, todaySlot.day, settings.delivery_day).slice(0, 3)}, wk ${todaySlot.week}`;
  return (
    <>
      <header className="top">
        <div className="top-row">
          <Link href="/" className="brand">Food Diary<small>{plan.rotation.weeks[todaySlot.week].theme}</small></Link>
          <Link href={`/week/${todaySlot.week}#${todaySlot.day}`} className="today" aria-label={`Today: ${label}`}>
            <small>Today</small><b>{label}</b>
          </Link>
        </div>
      </header>
      <Nav />
      <main>{children}</main>
    </>
  );
}
