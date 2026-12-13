import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildSearchIndex, searchRecipes, foldText, stemWord, queryTerms, type SearchDocument,
} from '../src/lib/recipe-search.ts';
import { searchDocument } from '../src/lib/recipe-search-data.ts';
import { groupByInitial } from '../src/lib/recipe-index.ts';
import { ingredientLines } from '../src/lib/recipe-markdown.ts';
import { entry } from './fixtures.ts';

function doc(overrides: Partial<SearchDocument> & Pick<SearchDocument, 'slug' | 'title'>): SearchDocument {
  return { tags: [], mainIngredients: [], category: 'Main Dish', cuisine: 'Test', ingredients: [], description: '', ...overrides };
}

const docs: SearchDocument[] = [
  doc({ slug: 'crispy-tacos', title: 'Crispy Beef Tacos', tags: ['tacos'], mainIngredients: ['Corn Tortillas'] }),
  doc({ slug: 'chicken-enchiladas', title: 'Chicken Enchiladas', mainIngredients: ['Chicken Thighs'], ingredients: ['2 cups chicken broth'] }),
  doc({ slug: 'rice-pilaf', title: 'Rice Pilaf', category: 'Side Dish', ingredients: ['2 cups chicken broth', '1 cup rice'] }),
  doc({ slug: 'chicken-noodle-soup', title: 'Chicken Noodle Soup', category: 'Soup', tags: ['soup'], ingredients: ['8 cups chicken stock', 'Egg noodles'] }),
  doc({ slug: 'birria', title: 'Birria with Consommé', mainIngredients: ['Dried Árbol Chiles'], ingredients: ['5 árbol chiles'] }),
  doc({ slug: 'mashed-potatoes', title: 'Mashed Potatoes', category: 'Side Dish', ingredients: ['2 lb potatoes', '1 shallot'] }),
  doc({ slug: 'pressure-beef', title: 'Pressure Cooker Beef', tags: ['pressure-cooker'] }),
  doc({ slug: 'berry-crumble', title: 'Berry Crumble', category: 'Dessert', ingredients: ['3 cups berries'] }),
];
const index = buildSearchIndex(docs);
const slugs = (query: string) => searchRecipes(index, query)?.map(result => result.slug);

test('U1 text folding removes accents and case', () => {
  assert.equal(foldText('Consommé'), 'consomme');
  assert.equal(foldText('ÁRBOL'), 'arbol');
  // Letters that are not accented forms still fold to plain ASCII.
  assert.equal(foldText('Łazanki'), 'lazanki');
  assert.equal(foldText('Smørrebrød Crème Brûlée Straße'), 'smorrebrod creme brulee strasse');
  assert.deepEqual(searchRecipes(buildSearchIndex([doc({ slug: 'lazanki', title: 'Łazanki (Polish Pasta)' })]), 'lazanki')?.map(r => r.slug), ['lazanki']);
  assert.deepEqual(slugs('consomme'), ['birria']);
  assert.deepEqual(slugs('ÁRBOL'), ['birria']);
  assert.deepEqual(slugs('arbol'), ['birria']);
});

test('U2 singular and plural forms match in both directions', () => {
  for (const [a, b] of [['taco', 'tacos'], ['noodle', 'noodles'], ['potato', 'potatoes'], ['berry', 'berries'], ['cookie', 'cookies'], ['peach', 'peaches']]) {
    assert.equal(stemWord(a), stemWord(b), `${a} / ${b}`);
  }
  assert.deepEqual(slugs('taco'), ['crispy-tacos']);
  assert.deepEqual(slugs('tacos'), ['crispy-tacos']);
  assert.deepEqual(slugs('potato'), ['mashed-potatoes']);
  assert.deepEqual(slugs('berry'), ['berry-crumble']);
  assert.ok(slugs('noodles')!.includes('chicken-noodle-soup'));
  // Words that only look plural keep their meaning.
  assert.equal(stemWord('asparagus'), 'asparagus');
  assert.equal(stemWord('hummus'), 'hummus');
});

test('U3 the last word can be partial while typing', () => {
  assert.ok(slugs('chick')!.includes('chicken-enchiladas'));
  assert.ok(slugs('enchi')!.includes('chicken-enchiladas'));
  // Earlier words must be whole words; only the word being typed is a prefix.
  assert.deepEqual(slugs('chick soup'), []);
  // A finished word (trailing space) is not treated as a prefix.
  assert.deepEqual(slugs('chick '), []);
});

test('U4 several words must all match, in any order', () => {
  assert.deepEqual(slugs('chicken soup'), ['chicken-noodle-soup']);
  assert.deepEqual(slugs('soup chicken'), slugs('chicken soup'));
  assert.deepEqual(slugs('chicken dessert'), []);
});

test('U5 synonyms connect related cooking words', () => {
  assert.ok(slugs('stock')!.includes('rice-pilaf'), 'stock finds broth recipes');
  assert.ok(slugs('broth')!.includes('chicken-noodle-soup'), 'broth finds stock recipes');
  assert.ok(slugs('consomme')!.includes('birria'));
  assert.deepEqual(slugs('instant pot'), ['pressure-beef']);
  assert.deepEqual(slugs('pressure cooker'), ['pressure-beef']);
  assert.ok(slugs('chili')!.includes('birria'), 'chili finds chile recipes');
});

test('U6 title matches outrank ingredient-only matches', () => {
  const results = slugs('chicken')!;
  assert.equal(results.indexOf('rice-pilaf'), results.length - 1);
  assert.ok(results.indexOf('chicken-enchiladas') < results.indexOf('rice-pilaf'));
  assert.ok(results.indexOf('chicken-noodle-soup') < results.indexOf('rice-pilaf'));
  // An exact word beats a synonym.
  const broth = slugs('broth')!;
  assert.ok(broth.indexOf('rice-pilaf') < broth.indexOf('chicken-noodle-soup'));
  // A full title match is first.
  assert.equal(slugs('rice pilaf')![0], 'rice-pilaf');
});

test('U7 results are deterministic and ties sort by title', () => {
  const tied = buildSearchIndex([
    doc({ slug: 'z', title: 'Zesty Corn' }),
    doc({ slug: 'a', title: 'Amazing Corn' }),
    doc({ slug: 'm', title: 'Mild Corn' }),
  ]);
  const first = searchRecipes(tied, 'corn')!;
  assert.deepEqual(first.map(result => result.slug), ['a', 'm', 'z']);
  assert.deepEqual(searchRecipes(tied, 'corn'), first);
  assert.deepEqual(searchRecipes(buildSearchIndex([...docs].reverse()), 'chicken'), searchRecipes(index, 'chicken'));
});

test('U8 empty and unusual input never throws', () => {
  // No searchable words means "no search": the caller shows every recipe.
  for (const query of ['', '   ', '!!!', '-', '\u0000', '(.*', 'the and']) assert.equal(searchRecipes(index, query), null, JSON.stringify(query));
  assert.deepEqual(slugs('[taco'), ['crispy-tacos']);
  assert.deepEqual(slugs('x'.repeat(1000)), []);
  assert.deepEqual(slugs(`${'taco '.repeat(200)}`), ['crispy-tacos']);
  assert.deepEqual(queryTerms('  Chicken,  SOUP! '), { terms: ['chicken', 'soup'], partialLast: false });
});

test('U9 words never match from the middle of another word', () => {
  assert.deepEqual(slugs('ham'), []);
  assert.deepEqual(slugs('allot'), []);
  assert.deepEqual(slugs('rice')!.sort(), ['rice-pilaf']);
});

test('U10 drafts never enter the search index', () => {
  const published = entry({ slug: 'published-one', title: 'Published taco' });
  const draft = entry({ slug: 'draft-one', title: 'Draft taco', publication_status: 'draft' });
  const built = [published, draft].map(searchDocument).filter((item): item is SearchDocument => item !== null);
  assert.deepEqual(built.map(item => item.slug), ['published-one']);
  assert.deepEqual(searchRecipes(buildSearchIndex(built), 'taco')?.map(result => result.slug), ['published-one']);
});

test('U11 only the Ingredients section supplies ingredient lines', () => {
  const markdown = `Intro mentions quinoa.

## Ingredients

### Sauce

- 2 cups chicken broth
- 1 tbsp **dried** oregano
  - Mexican oregano preferred

## Instructions

1. Add saffron.

## Notes

- Swap in tarragon.
`;
  const lines = ingredientLines(markdown);
  assert.deepEqual(lines, ['2 cups chicken broth', '1 tbsp dried oregano', 'Mexican oregano preferred']);
  const local = buildSearchIndex([doc({ slug: 'one', title: 'One', ingredients: lines })]);
  for (const word of ['quinoa', 'saffron', 'tarragon']) assert.deepEqual(searchRecipes(local, word), [], word);
  assert.deepEqual(searchRecipes(local, 'oregano')?.map(result => result.slug), ['one']);
});

test('U12 searching a large collection stays fast', () => {
  const words = ['chicken', 'beef', 'taco', 'soup', 'rice', 'bean', 'corn', 'lime', 'garlic', 'onion'];
  const large = buildSearchIndex(Array.from({ length: 1000 }, (_, i) => doc({
    slug: `recipe-${i}`, title: `${words[i % 10]} ${words[(i * 7) % 10]} dish ${i}`,
    ingredients: Array.from({ length: 12 }, (_, j) => `1 cup ${words[(i + j) % 10]}s`),
    description: 'A synthetic recipe used to measure search speed.',
  })));
  const run = () => {
    const start = performance.now();
    for (let i = 0; i < 100; i++) searchRecipes(large, `${words[i % 10]} ${words[(i + 3) % 10]}`);
    return performance.now() - start;
  };
  run(); // warm-up
  // Best of three: one slow moment on a shared CI machine should not fail the build.
  const best = Math.min(run(), run(), run());
  assert.ok(best < 1000, `100 searches over 1,000 recipes took ${best.toFixed(0)} ms; must be under 1 second`);
});

test('I1 the A-Z index groups by first letter, ignoring case and accents', () => {
  const groups = groupByInitial([
    { title: 'zucchini bread', slug: 'z' }, { title: 'Árbol salsa', slug: 'arbol' },
    { title: 'apple pie', slug: 'apple' }, { title: '3-Bean Chili', slug: 'three' },
    { title: 'Banana Bread', slug: 'banana' }, { title: 'Avocado Toast', slug: 'avocado' },
    { title: '🌶️ Chipotle BBQ Sauce', slug: 'chipotle' }, { title: 'Łazanki', slug: 'lazanki' },
    { title: 'Cabbage Slaw', slug: 'cabbage' },
  ]);
  assert.deepEqual(groups.map(group => group.letter), ['#', 'A', 'B', 'C', 'L', 'Z']);
  // A leading emoji or symbol is skipped when filing and sorting a title.
  assert.deepEqual(groups[3].items.map(item => item.slug), ['cabbage', 'chipotle']);
  assert.deepEqual(groups[4].items.map(item => item.slug), ['lazanki']);
  assert.deepEqual(groups[1].items.map(item => item.slug), ['apple', 'arbol', 'avocado']);
  assert.deepEqual(groups[0].items.map(item => item.slug), ['three']);
});

test('I2 the A-Z index leaves out drafts', () => {
  const groups = groupByInitial([
    entry({ slug: 'published-a', title: 'Alpha' }),
    entry({ slug: 'draft-b', title: 'Bravo', publication_status: 'draft' }),
  ].map(recipe => ({ ...recipe.data })));
  assert.deepEqual(groups.flatMap(group => group.items.map(item => item.slug)), ['published-a']);
});
