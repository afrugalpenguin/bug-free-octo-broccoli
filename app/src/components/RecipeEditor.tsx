'use client';

// The add/edit recipe form. Three ways to fill it - a link, pasted text, or
// typing - and they all land in the same fields. Each ingredient line is
// matched to a food and a weight as she types; anything I am not sure of is
// highlighted for her to check, and anything left unmatched still saves, as
// "needs checking", so a recipe never has to be finished in one sitting.

import { useMemo, useState, useTransition } from 'react';
import { draftFromLines, parsePastedRecipe, type IngredientDraft } from '@/lib/import';
import { addFoodAction, importFromUrlAction, saveRecipeAction, type RecipePayload } from '@/app/recipe-actions';
import type { Food, Recipe } from '@/lib/plan/types';

type Row = IngredientDraft & { key: number };

export interface EditorInit {
  id: string | null;
  name: string;
  serves: number;
  source: string;
  bucket: string;
  notes: string;
  method: string[];
  rows: IngredientDraft[];
}

const AISLES: [string, string][] = [
  ['meat', 'Meat'], ['fish', 'Fish'], ['dairy', 'Dairy'], ['bakery', 'Bakery'],
  ['fresh', 'Fruit & Veg'], ['frozen', 'Frozen'], ['tinned', 'Tinned'], ['cupboard', 'Cupboard'],
];

let nextKey = 1;
const keyed = (d: IngredientDraft[]): Row[] => d.map(x => ({ ...x, key: nextKey++ }));
const foodLabel = (key: string, f?: Food) =>
  `${key.replace(/_/g, ' ')}${f && typeof f.label_name === 'string' ? ` (${f.label_name})` : ''}`;

export function RecipeEditor({ init, foods: initialFoods, recipes, buckets }: {
  init: EditorInit;
  foods: Record<string, Food>;
  recipes: Record<string, Recipe>;
  buckets: string[];
}) {
  const [foods, setFoods] = useState(initialFoods);
  const [name, setName] = useState(init.name);
  const [serves, setServes] = useState(init.serves);
  const [source, setSource] = useState(init.source);
  const [bucket, setBucket] = useState(init.bucket);
  const [notes, setNotes] = useState(init.notes);
  const [method, setMethod] = useState(init.method.join('\n'));
  const [rows, setRows] = useState<Row[]>(keyed(init.rows));
  const [url, setUrl] = useState('');
  const [pasted, setPasted] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [labelFor, setLabelFor] = useState<number | null>(null);

  const plan = useMemo(() => ({ foods, recipes }), [foods, recipes]);
  const foodKeys = useMemo(() => Object.keys(foods).sort(), [foods]);

  function fill(r: { name?: string | null; serves?: number | null; ingredients: string[]; method: string[]; source?: string | null }) {
    if (r.name) setName(r.name);
    if (r.serves) setServes(r.serves);
    if (r.source) setSource(r.source);
    setMethod(r.method.join('\n'));
    setRows(keyed(draftFromLines(r.ingredients, plan)));
    const unsure = draftFromLines(r.ingredients, plan).filter(d => d.status !== 'matched').length;
    setMessage(`Read ${r.ingredients.length} ingredients and ${r.method.length} steps.${unsure ? ` ${unsure} need a look - they are highlighted.` : ''}`);
  }

  const update = (key: number, patch: Partial<Row>) =>
    setRows(rs => rs.map(r => (r.key === key ? { ...r, ...patch } : r)));

  // Retyping a line re-reads it from scratch.
  const reread = (key: number, raw: string) => {
    const [d] = draftFromLines([raw], plan);
    setRows(rs => rs.map(r => (r.key === key ? { ...d, key } : r)));
  };

  const chooseFood = (key: number, food: string) => {
    const row = rows.find(r => r.key === key)!;
    const [d] = draftFromLines([row.raw], { foods, recipes });
    update(key, {
      food: food || null,
      aisle: row.aisle ?? d.aisle ?? 'cupboard',
      status: food && row.grams ? 'matched' : food ? 'check' : 'unmatched',
    });
  };

  const unmatched = rows.filter(r => !r.food || !r.grams);

  function save() {
    setError(null);
    const payload: RecipePayload = {
      id: init.id,
      name: name.trim(),
      serves: Math.max(1, Math.round(serves || 1)),
      source: source.trim(),
      bucket: bucket.trim(),
      notes: notes.trim(),
      method: method.split('\n').map(s => s.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean),
      ingredients: rows.filter(r => r.food && r.grams).map(r => ({
        food: r.food!, grams: Number(r.grams), display: (r.display || r.raw).trim(), aisle: r.aisle ?? 'cupboard',
      })),
      unmatched: unmatched.map(r => r.raw.trim()).filter(Boolean),
    };
    if (!payload.name) { setError('It needs a name.'); return; }
    start(async () => {
      const res = await saveRecipeAction(payload);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div className="stack">
      {init.id === null && (
        <section className="block stack">
          <h2>Start from somewhere</h2>
          <div className="field">
            <label htmlFor="import-url">A link to a recipe</label>
            <div className="row">
              <input id="import-url" className="text" style={{ flex: 1 }} type="url" inputMode="url" placeholder="https://..."
                value={url} onChange={e => setUrl(e.target.value)} />
              <button type="button" className="btn secondary" disabled={!url || pending} onClick={() => start(async () => {
                setError(null);
                const res = await importFromUrlAction(url.trim());
                if ('error' in res) setError(res.error ?? 'Could not read that link.');
                else fill({ ...res.recipe, source: res.recipe.source ?? url.trim() });
              })}>Read it</button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="import-text">Or paste the recipe text</label>
            <textarea id="import-text" className="text" placeholder="Paste from a message, a post or a website"
              value={pasted} onChange={e => setPasted(e.target.value)} />
            <span className="hint">Ingredients and method in one go is fine. I split them up.</span>
            <div><button type="button" className="btn secondary" disabled={!pasted.trim()} onClick={() => fill(parsePastedRecipe(pasted))}>Read it</button></div>
          </div>
          <p className="hint">Or just fill in the form below.</p>
        </section>
      )}

      {message && <p className="callout good" role="status">{message}</p>}

      <section className="block stack">
        <div className="field">
          <label htmlFor="r-name">Name</label>
          <input id="r-name" className="text" value={name} onChange={e => setName(e.target.value)} required />
        </div>
        <div className="row">
          <div className="field" style={{ flex: '0 0 7rem' }}>
            <label htmlFor="r-serves">Serves</label>
            <input id="r-serves" className="text" type="number" min={1} max={40} inputMode="numeric"
              value={serves} onChange={e => setServes(Number(e.target.value))} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="r-bucket">Shelf in the bank</label>
            <input id="r-bucket" className="text" list="buckets" value={bucket} onChange={e => setBucket(e.target.value)} placeholder="Added by us" />
            <datalist id="buckets">{buckets.map(b => <option key={b} value={b} />)}</datalist>
          </div>
        </div>
        <div className="field">
          <label htmlFor="r-source">Where it is from</label>
          <input id="r-source" className="text" value={source} onChange={e => setSource(e.target.value)} placeholder="A link, a book, a friend" />
        </div>
      </section>

      <section className="block stack">
        <h2>Ingredients</h2>
        <p className="hint">Each line needs a food and a weight for the macros and the basket. Yellow lines are guesses to check; red ones I could not match.</p>
        <datalist id="food-keys">{foodKeys.map(k => <option key={k} value={k}>{foodLabel(k, foods[k])}</option>)}</datalist>
        {rows.map((r, i) => (
          <div key={r.key} className={`ing-row ${!r.food ? 'unmatched' : r.status === 'matched' && r.grams ? '' : 'check'}`}>
            <div className="field">
              <label htmlFor={`raw-${r.key}`}>Line {i + 1}</label>
              <input id={`raw-${r.key}`} className="text" defaultValue={r.raw}
                onBlur={e => { if (e.target.value !== r.raw) reread(r.key, e.target.value); }} />
            </div>
            <div className="cols">
              <div className="field">
                <label htmlFor={`food-${r.key}`}>Food</label>
                <input id={`food-${r.key}`} className="text" list="food-keys" defaultValue={r.food ?? ''} key={`f${r.food}`}
                  placeholder={r.candidates[0] ? `maybe ${r.candidates[0].key}` : 'search foods'}
                  onBlur={e => { const v = e.target.value.trim(); if (v === '' || foods[v]) chooseFood(r.key, v); else e.target.value = r.food ?? ''; }} />
              </div>
              <div className="field">
                <label htmlFor={`g-${r.key}`}>Grams</label>
                <input id={`g-${r.key}`} className="text" type="number" min={0} step="any" inputMode="decimal" value={r.grams ?? ''}
                  onChange={e => update(r.key, { grams: e.target.value === '' ? null : Number(e.target.value), status: r.food ? 'matched' : 'unmatched' })} />
              </div>
            </div>
            {r.candidates.length > 1 && !r.food && (
              <div className="row">{r.candidates.slice(0, 3).map(c => (
                <button type="button" key={c.key} className="btn secondary small" onClick={() => chooseFood(r.key, c.key)}>{c.key.replace(/_/g, ' ')}</button>
              ))}</div>
            )}
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <select aria-label={`Aisle for line ${i + 1}`} className="text" style={{ width: 'auto', minHeight: 36 }} value={r.aisle ?? 'cupboard'}
                onChange={e => update(r.key, { aisle: e.target.value })}>
                {AISLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <span className="row">
                <button type="button" className="btn quiet small" onClick={() => setLabelFor(labelFor === r.key ? null : r.key)}>New food</button>
                <button type="button" className="btn quiet small" onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))}>Remove</button>
              </span>
            </div>
            {labelFor === r.key && (
              <NewFoodForm initialName={r.candidates.length ? '' : r.raw} onCancel={() => setLabelFor(null)} onAdded={(key, food) => {
                setFoods(f => ({ ...f, [key]: food }));
                update(r.key, { food: key, status: r.grams ? 'matched' : 'check' });
                setLabelFor(null);
              }} />
            )}
          </div>
        ))}
        <div><button type="button" className="btn secondary small" onClick={() => setRows(rs => [...rs, ...keyed([{ raw: '', food: null, candidates: [], grams: null, display: '', aisle: 'cupboard', status: 'unmatched' }])])}>Add a line</button></div>
      </section>

      <section className="block stack">
        <div className="field">
          <label htmlFor="r-method">Method</label>
          <textarea id="r-method" className="text" style={{ minHeight: '10rem' }} value={method} onChange={e => setMethod(e.target.value)} />
          <span className="hint">One step per line.</span>
        </div>
        <div className="field">
          <label htmlFor="r-notes">Notes</label>
          <textarea id="r-notes" className="text" style={{ minHeight: '4rem' }} value={notes} onChange={e => setNotes(e.target.value)} />
        </div>
      </section>

      {unmatched.length > 0 && (
        <p className="callout warn">{unmatched.length} line{unmatched.length === 1 ? '' : 's'} still need{unmatched.length === 1 ? 's' : ''} a food or a weight. You can save now - it goes in the bank as needing checking, and shows no macros until those are filled in.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button type="button" className="btn" disabled={pending} onClick={save}>{pending ? 'Saving...' : 'Save recipe'}</button></div>
    </div>
  );
}

function NewFoodForm({ initialName, onAdded, onCancel }: {
  initialName: string; onAdded: (key: string, food: Food) => void; onCancel: () => void;
}) {
  const [v, setV] = useState({ name: initialName, kcal: '', protein: '', carbs: '', fat: '', fibre: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const num = (s: string) => (s.trim() === '' ? 0 : Number(s));
  const fields: [keyof typeof v, string][] = [['kcal', 'kcal'], ['protein', 'Protein g'], ['carbs', 'Carbs g'], ['fat', 'Fat g'], ['fibre', 'Fibre g']];
  return (
    <div className="block stack" style={{ marginBottom: 0 }}>
      <strong className="small">A new food, off the packet - per 100g</strong>
      <div className="field">
        <label htmlFor="nf-name">Name</label>
        <input id="nf-name" className="text" value={v.name} onChange={e => setV({ ...v, name: e.target.value })} />
      </div>
      <div className="row">
        {fields.map(([k, l]) => (
          <div key={k} className="field" style={{ flex: '1 1 5rem' }}>
            <label htmlFor={`nf-${k}`}>{l}</label>
            <input id={`nf-${k}`} className="text" type="number" min={0} step="any" inputMode="decimal" value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} />
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="btn small" disabled={pending || !v.name.trim()} onClick={() => start(async () => {
          const per = { kcal: num(v.kcal), protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat), fibre: num(v.fibre) };
          const res = await addFoodAction({ name: v.name, ...per });
          if ('error' in res) setError(res.error);
          else onAdded(res.key, { per_100g: per, source: 'label', label_name: v.name });
        })}>Add food</button>
        <button type="button" className="btn quiet small" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
