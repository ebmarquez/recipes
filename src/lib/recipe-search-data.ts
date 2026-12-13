// Build-time only: turns a published recipe into its searchable document.
// Kept apart from recipe-search.ts so the browser bundle never loads the
// Markdown parser.
import type { Recipe } from './recipe-contract.ts';
import type { SearchDocument } from './recipe-search.ts';
import { isPublished } from './publication.ts';
import { ingredientLines } from './recipe-markdown.ts';

export function searchDocument(recipe: { data: Recipe; body?: string }): SearchDocument | null {
  const { data } = recipe;
  if (!isPublished(data)) return null;
  return {
    slug: data.slug,
    title: data.title,
    tags: data.tags.filter(tag => tag !== 'recipe'),
    mainIngredients: data.main_ingredients,
    category: data.category,
    cuisine: data.cuisine,
    ingredients: ingredientLines(recipe.body ?? ''),
    description: data.description,
  };
}

/** JSON that is safe to place inside a <script type="application/json"> element. */
export function serializeSearchData(documents: SearchDocument[]): string {
  return JSON.stringify(documents).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
