import Link from 'next/link';
import type { CardData } from '@/lib/plan/view';

// One recipe: the face shows what it is and what is in it, and the full
// ingredients and method fold away underneath rather than going missing.
export function RecipeCard({ card, extra, open = false, link = true, heading = 'h3' }: {
  card: CardData; extra?: React.ReactNode; open?: boolean; link?: boolean; heading?: 'h2' | 'h3';
}) {
  const H = heading;
  const hasFull = card.ingredients.length || card.fromLines.length || card.method.length;
  return (
    <article className="card" id={`r-${card.id}`}>
      <H className="card-title">{link ? <Link href={`/recipes/${card.id}`}>{card.name}</Link> : card.name}</H>
      {(card.book || card.tag || card.needsChecking) && (
        <div className="tag-row">
          {card.book && <span className="tag book">{card.book}</span>}
          {card.tag && <span className={`tag ${card.tag[1] === 'freezer' ? 'freezer' : ''}`}>{card.tag[0]}</span>}
          {card.needsChecking && <span className="tag check">Needs checking</span>}
        </div>
      )}
      {card.meta && <p className="servings">{card.meta}</p>}
      {card.classification && <p className="classification">{card.classification}</p>}
      {card.notes && <p className="card-notes">{card.notes}</p>}
      {card.preview && <p className="preview">{card.preview}</p>}
      <div className={`macro${card.macro ? '' : ' empty'}`}>
        {card.macro ? <>{card.macro} <em>per portion</em></> : 'No macros until every ingredient is matched.'}
      </div>
      {extra}
      {hasFull ? (
        <details className="full" open={open}>
          <summary>Full recipe</summary>
          <RecipeBody card={card} />
        </details>
      ) : null}
    </article>
  );
}

export function RecipeBody({ card }: { card: CardData }) {
  return (
    <>
      {(card.fromLines.length > 0 || card.ingredients.length > 0) && (
        <ul className="ingredients">
          {card.fromLines.map(f => (
            <li key={f.id} className="aside">{f.share} of <Link href={`/recipes/${f.id}`}><strong>{f.name}</strong></Link></li>
          ))}
          {card.ingredients.map((i, n) => <li key={n} className={i.aside ? 'aside' : undefined}>{i.text}</li>)}
        </ul>
      )}
      {card.method.length > 0 && <ol className="method">{card.method.map((m, n) => <li key={n}>{m}</li>)}</ol>}
      {card.serving && <p className="notes">{card.serving}</p>}
      {card.adults && <p className="notes"><strong>Adults:</strong> {card.adults}</p>}
      {card.link && <p className="notes"><a href={card.link} target="_blank" rel="noreferrer noopener">Original recipe</a></p>}
    </>
  );
}
