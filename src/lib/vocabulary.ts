// Shared vocabulary for recipe metadata, so filters and search stay tidy.
// To add a new cuisine or category, add it here in the same change as the recipe.
import type { Recipe } from './recipe-contract.ts';
import { foldText, stemWord } from './recipe-search.ts';

export const CUISINES: readonly string[] = [
  'American', 'Argentine', 'Asian-Inspired', 'Chinese', 'European', 'French', 'International',
  'Italian', 'Italian-American', 'Japanese', 'Korean', 'Mediterranean', 'Mexican', 'Middle Eastern',
  'Polish', 'Russian', 'Southern', 'Tex-Mex', 'Thai',
];

export const CATEGORIES: readonly string[] = [
  'Baking Component', 'Beverage', 'Bread', 'Breakfast', 'Condiment', 'Dairy', 'Dessert',
  'Main Dish', 'Sauce', 'Side Dish', 'Soup',
];

/** Too common to be a useful "main ingredient" filter choice. */
export const PANTRY_STAPLES: readonly string[] = ['Salt', 'Kosher Salt', 'Sea Salt', 'Water', 'Ice'];

const TAG_FORMAT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VOCABULARY_FILE = 'src/lib/vocabulary.ts';

function ingredientKey(name: string): string {
  return foldText(name).split(/[^a-z0-9]+/).filter(Boolean).map(stemWord).join(' ');
}

/** Vocabulary problems in a recipe collection, one message per problem; empty when clean. */
export function checkVocabulary(recipes: readonly { filename: string; data: Recipe }[]): string[] {
  const errors: string[] = [];
  const pantry = new Set(PANTRY_STAPLES.map(ingredientKey));
  const spellings = new Map<string, Map<string, Set<string>>>();
  for (const { filename, data } of recipes) {
    if (!CUISINES.includes(data.cuisine)) {
      errors.push(`${filename}: cuisine "${data.cuisine}" is not in the shared list; use an existing cuisine or add it to ${VOCABULARY_FILE}`);
    }
    if (!CATEGORIES.includes(data.category)) {
      errors.push(`${filename}: category "${data.category}" is not in the shared list; use an existing category or add it to ${VOCABULARY_FILE}`);
    }
    for (const ingredient of data.main_ingredients) {
      const key = ingredientKey(ingredient);
      if (pantry.has(key)) errors.push(`${filename}: main_ingredients "${ingredient}" is a pantry staple; list it only under ## Ingredients`);
      const byKey = spellings.get(key) ?? new Map<string, Set<string>>();
      byKey.set(ingredient, (byKey.get(ingredient) ?? new Set()).add(filename));
      spellings.set(key, byKey);
    }
    const badTags = data.tags.filter(tag => !TAG_FORMAT.test(tag));
    const repeated = data.tags.filter((tag, position) => data.tags.indexOf(tag) !== position);
    if (badTags.length) errors.push(`${filename}: tags ${badTags.map(tag => `"${tag}"`).join(', ')} must be lowercase words joined by hyphens`);
    if (repeated.length) errors.push(`${filename}: tags ${[...new Set(repeated)].map(tag => `"${tag}"`).join(', ')} appear more than once`);
  }
  for (const byKey of spellings.values()) {
    if (byKey.size < 2) continue;
    const names = [...byKey.keys()].toSorted();
    const files = [...new Set([...byKey.values()].flatMap(set => [...set]))].toSorted();
    errors.push(`main_ingredients spelled differently across recipes: ${names.map(name => `"${name}"`).join(', ')} (${files.join(', ')}); pick one spelling`);
  }
  return errors;
}
