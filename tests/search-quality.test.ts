// Search quality on the real recipe collection. Written so adding recipes
// does not break them: they check properties, not fixed result lists.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRecipes } from '../src/lib/read-recipes.ts';
import { publishedRecipes } from '../src/lib/publication.ts';
import { searchDocument } from '../src/lib/recipe-search-data.ts';
import { buildSearchIndex, searchRecipes, foldText } from '../src/lib/recipe-search.ts';

const recipes = publishedRecipes(await readRecipes());
const index = buildSearchIndex(recipes.map(recipe => searchDocument(recipe)!));
const slugs = (query: string) => searchRecipes(index, query)?.map(result => result.slug) ?? [];

test('G1 every published recipe is the top result for its own title', () => {
  for (const { data } of recipes) assert.equal(slugs(data.title)[0], data.slug, data.title);
});

test('G2 every published recipe is found by each of its main ingredients', () => {
  for (const { data } of recipes) {
    for (const ingredient of data.main_ingredients) assert.ok(slugs(ingredient).includes(data.slug), `${data.slug}: ${ingredient}`);
  }
});

test('G3 "taco" finds every taco recipe, ahead of recipes that only mention tacos', () => {
  const tacoTitles = recipes.filter(({ data }) => /\btacos?\b/i.test(data.title)).map(({ data }) => data.slug);
  assert.ok(tacoTitles.length >= 2);
  for (const query of ['taco', 'tacos', 'Taco']) {
    assert.deepEqual(new Set(slugs(query).slice(0, tacoTitles.length)), new Set(tacoTitles), query);
  }
});

test('G4 "cilantro" finds recipes that use it, not just ones tagged with it', () => {
  const uses = recipes.filter(recipe => /cilantro/i.test(searchDocument(recipe)!.ingredients.join(' ')));
  assert.ok(uses.length >= 10, `expected at least 10 recipes using cilantro, found ${uses.length}`);
  assert.ok(slugs('cilantro').length >= uses.length);
});

test('G5 "consommé" and "consomme" both find birria', () => {
  const birria = recipes.filter(({ data }) => /birria/i.test(data.title)).map(({ data }) => data.slug);
  assert.ok(birria.length >= 1);
  for (const query of ['consommé', 'consomme', 'Consomme']) {
    for (const slug of birria) assert.ok(slugs(query).includes(slug), `${query} -> ${slug}`);
  }
  assert.equal(foldText('consommé'), 'consomme');
});
