import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkVocabulary, CUISINES, CATEGORIES } from '../src/lib/vocabulary.ts';
import { readRecipes } from '../src/lib/read-recipes.ts';
import { entry } from './fixtures.ts';

const valid = { cuisine: 'Mexican', category: 'Main Dish' } as const;

test('V1 an unknown cuisine or category fails with the file and field', () => {
  const errors = checkVocabulary([
    entry({ ...valid, slug: 'one', title: 'One', cuisine: 'Mexican-Inspired' }),
    entry({ ...valid, slug: 'two', title: 'Two', category: 'Mains' }),
  ]);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^one\.md: cuisine "Mexican-Inspired"/);
  assert.match(errors[0], /src\/lib\/vocabulary\.ts/);
  assert.match(errors[1], /^two\.md: category "Mains"/);
  assert.deepEqual(checkVocabulary([entry({ ...valid, slug: 'ok', title: 'Ok' })]), []);
  assert.ok(CUISINES.includes('Mexican') && CATEGORIES.includes('Soup'));
});

test('V2 near-duplicate main ingredients across recipes fail', () => {
  const errors = checkVocabulary([
    entry({ ...valid, slug: 'a', title: 'A', main_ingredients: ['Sweet Potato'] }),
    entry({ ...valid, slug: 'b', title: 'B', main_ingredients: ['Sweet Potatoes'] }),
    entry({ ...valid, slug: 'c', title: 'C', main_ingredients: ['sweet potato'] }),
  ]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /"Sweet Potato", "Sweet Potatoes", "sweet potato"/);
  assert.match(errors[0], /a\.md, b\.md, c\.md/);
  // Identical spellings are fine.
  assert.deepEqual(checkVocabulary([
    entry({ ...valid, slug: 'a', title: 'A', main_ingredients: ['Red Onion'] }),
    entry({ ...valid, slug: 'b', title: 'B', main_ingredients: ['Red Onion'] }),
  ]), []);
});

test('V3 pantry staples are not main ingredients', () => {
  for (const staple of ['Salt', 'Kosher Salt', 'water']) {
    const errors = checkVocabulary([entry({ ...valid, main_ingredients: ['Rice', staple] })]);
    assert.equal(errors.length, 1, staple);
    assert.match(errors[0], /main_ingredients/);
  }
  // Seasonings that define a dish are allowed.
  assert.deepEqual(checkVocabulary([entry({ ...valid, main_ingredients: ['Spaghetti', 'Black Pepper'] })]), []);
});

test('V4 tags are lowercase-hyphenated and not repeated', () => {
  for (const tags of [['recipe', 'Comfort Food'], ['recipe', 'one_pan'], ['recipe', 'tacos', 'tacos'], ['recipe', '-soup']]) {
    const errors = checkVocabulary([entry({ ...valid, tags })]);
    assert.equal(errors.length, 1, JSON.stringify(tags));
    assert.match(errors[0], /tags/);
  }
  assert.deepEqual(checkVocabulary([entry({ ...valid, tags: ['recipe', 'air-fryer', '30-minute'] })]), []);
});

test('the real recipe collection follows the vocabulary', async () => {
  assert.deepEqual(checkVocabulary(await readRecipes()), []);
});
