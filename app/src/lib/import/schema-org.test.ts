import { describe, expect, it } from 'vitest';
import { cleanText, extractRecipeFromHtml, parseServes } from './schema-org';

const graphPage = `<!doctype html><html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Not this"}</script>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "name": "Some Food Site" },
    { "@type": "WebPage", "@id": "https://example.com/chilli#page" },
    {
      "@type": ["Recipe"],
      "name": "Smoky Bean &amp; Beef Chilli",
      "recipeYield": ["4", "4 servings"],
      "mainEntityOfPage": { "@id": "https://example.com/chilli" },
      "recipeIngredient": [
        "500g lean beef mince",
        "1 x 400g tin chopped tomatoes",
        "&frac12; tsp ground cumin",
        "<b>2</b> garlic cloves, crushed"
      ],
      "recipeInstructions": [
        {
          "@type": "HowToSection",
          "name": "For the chilli",
          "itemListElement": [
            { "@type": "HowToStep", "text": "<p>Brown the mince in a large pan.</p>" },
            { "@type": "HowToStep", "text": "Add the garlic &amp; cumin and cook for 1 minute." }
          ]
        },
        {
          "@type": "HowToSection",
          "name": "To finish",
          "itemListElement": [{ "@type": "HowToStep", "name": "Stir in the tomatoes &#8211; simmer 20 mins." }]
        }
      ]
    }
  ]
}
</script></head><body></body></html>`;

describe('extractRecipeFromHtml', () => {
  it('finds a Recipe inside @graph with HowToSection steps', () => {
    const r = extractRecipeFromHtml(graphPage);
    expect(r).toEqual({
      name: 'Smoky Bean & Beef Chilli',
      serves: 4,
      ingredients: ['500g lean beef mince', '1 x 400g tin chopped tomatoes', '\u{bd} tsp ground cumin', '2 garlic cloves, crushed'],
      method: [
        'Brown the mince in a large pan.',
        'Add the garlic & cumin and cook for 1 minute.',
        'Stir in the tomatoes - simmer 20 mins.',
      ],
      source: 'https://example.com/chilli',
    });
  });

  it('prefers the URL I fetched as the source', () => {
    expect(extractRecipeFromHtml(graphPage, 'https://example.com/x')?.source).toBe('https://example.com/x');
  });

  it('reads a top-level array and plain string steps', () => {
    const html = `<script type='application/ld+json'>[{"@type":"Recipe","name":"Dal","recipeYield":"Serves 6",
      "recipeIngredient":["500g red lentils"],"recipeInstructions":["Rinse the lentils.","Simmer."]}]</script>`;
    expect(extractRecipeFromHtml(html)).toMatchObject({ name: 'Dal', serves: 6, method: ['Rinse the lentils.', 'Simmer.'], source: null });
  });

  it('splits a single HTML instructions string into steps', () => {
    const html = `<script type="application/ld+json">{"@type":"http://schema.org/Recipe","name":"Soup","recipeYield":4,
      "recipeInstructions":"<ol><li>Chop.</li><li>Boil.</li></ol>"}</script>`;
    expect(extractRecipeFromHtml(html)).toMatchObject({ serves: 4, method: ['Chop.', 'Boil.'], ingredients: [] });
  });

  it('survives raw newlines in strings and broken blocks', () => {
    const html = `<script type="application/ld+json">{ not json</script>
      <script type="application/ld+json">{"@type":"Recipe","name":"Line\nbreak"}</script>`;
    expect(extractRecipeFromHtml(html)?.name).toBe('Line break');
  });

  it('returns null when there is no recipe', () => {
    expect(extractRecipeFromHtml('<html><body>hello</body></html>')).toBeNull();
    expect(extractRecipeFromHtml(graphPage.replace('["Recipe"]', '"Thing"'))).toBeNull();
  });
});

describe('parseServes', () => {
  it('reads the shapes recipeYield comes in', () => {
    expect(parseServes('4')).toBe(4);
    expect(parseServes('Serves 4')).toBe(4);
    expect(parseServes(['4', '4 servings'])).toBe(4);
    expect(parseServes(6)).toBe(6);
    expect(parseServes('a few')).toBeNull();
    expect(parseServes(null)).toBeNull();
  });
});

describe('cleanText', () => {
  it('strips tags and decodes entities', () => {
    expect(cleanText('<p>Salt &amp; pepper&nbsp;&#39;to taste&#x27;</p>')).toBe("Salt & pepper 'to taste'");
    expect(cleanText('&lt;b&gt;bold&lt;/b&gt;')).toBe('bold');
  });
});
