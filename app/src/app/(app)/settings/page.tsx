import { saveSettingsAction, signOutAction } from '@/app/actions';
import { Field } from '@/components/Field';
import { pageContext } from '@/server/context';
import { WEEKDAY_IDS, WEEKDAY_NAME } from '@/lib/plan/slots';

const CYCLES: [string, string][] = [['auto', 'Auto'], ['1', 'Cycle 1 (double freezer bags)'], ['2', 'Cycle 2+ (single bags)']];

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { plan, settings, member } = await pageContext();
  const saved = (await searchParams).saved;
  const allowed = plan.scaffold.defaults.delivery_days_allowed;
  return (
    <>
      <h1>Settings</h1>
      {saved && <p className="callout good">Saved. The shared ones change for both of you straight away.</p>}
      <form action={saveSettingsAction} className="stack">
        <fieldset>
          <legend>Shared with the household</legend>
          <Field id="delivery_day" label="Delivery day" hint="Prep is the day after delivery and has to land before the working week.">
            {p => (
              <select {...p} name="delivery_day" defaultValue={settings.delivery_day}>
                {allowed.map(d => <option key={d} value={d}>{WEEKDAY_NAME[d]}</option>)}
              </select>
            )}
          </Field>
          <Field id="anchor_date" label="Cycle 1 anchor date" hint="The first delivery day of cycle 1. Today and the cycle count from it.">
            {p => <input {...p} type="date" name="anchor_date" defaultValue={settings.anchor_date} required />}
          </Field>
          <fieldset>
            <legend>Current cycle</legend>
            {CYCLES.map(([v, l]) => (
              <label key={v} className="choice">
                <input type="radio" name="current_cycle" value={v} defaultChecked={settings.current_cycle === v} />{l}
              </label>
            ))}
          </fieldset>
        </fieldset>
        <fieldset>
          <legend>Just for you</legend>
          <Field id="week_start_day" label="Week starts on" hint="Reading order only. It does not move delivery, prep or the roast.">
            {p => (
              <select {...p} name="week_start_day" defaultValue={settings.week_start_day}>
                {WEEKDAY_IDS.map(d => <option key={d} value={d}>{WEEKDAY_NAME[d]}</option>)}
              </select>
            )}
          </Field>
        </fieldset>
        <button className="btn">Save</button>
      </form>
      <section className="block" style={{ marginTop: '1.5rem' }}>
        <p className="small muted">Signed in as {member.email}</p>
        <form action={signOutAction}><button className="btn secondary small">Sign out</button></form>
      </section>
    </>
  );
}
