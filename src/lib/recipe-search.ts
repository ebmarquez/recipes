// Recipe search used by the homepage box. Pure functions only: no DOM, no
// Markdown parsing, so the same code runs in the browser and in Node tests.

/** The searchable text of one published recipe, generated at build time. */
export interface SearchDocument {
  slug: string;
  title: string;
  tags: string[];
  mainIngredients: string[];
  category: string;
  cuisine: string;
  /** Lines from the recipe's own `## Ingredients` section. */
  ingredients: string[];
  description: string;
}

export interface SearchResult {
  slug: string;
  score: number;
}

type FieldName = Exclude<keyof SearchDocument, 'slug'>;

/** How much a match in each field counts. Title matches matter most. */
export const FIELD_WEIGHTS: Readonly<Record<FieldName, number>> = {
  title: 10,
  tags: 6,
  mainIngredients: 6,
  category: 5,
  cuisine: 4,
  ingredients: 3,
  description: 2,
};

const EXACT = 1;
const SYNONYM = 0.9;
const PREFIX = 0.6;
const ALL_TERMS_IN_TITLE_BONUS = 5;
const EXACT_TITLE_BONUS = 20;
const MAX_TERMS = 20;
const MIN_PREFIX_LENGTH = 2;

const STOP_WORDS = new Set(['a', 'an', 'and', 'the', 'or', 'of', 'with', 'in', 'for', 'to', 'on']);

/** Multi-word names that mean the same appliance or ingredient. */
const PHRASES: readonly [RegExp, string][] = [
  [/\b(?:instant pots?|pressure cookers?)\b/g, 'pressurecooker'],
  [/\b(?:slow cookers?|crock pots?|crockpots?)\b/g, 'slowcooker'],
  [/\b(?:green onions?|spring onions?|scallions?)\b/g, 'scallion'],
];

/**
 * Extra word stems a search term also finds. One-directional on purpose:
 * "broth" also finds consommé, but "consomme" finds only consommé.
 */
const SYNONYMS: ReadonlyMap<string, readonly string[]> = new Map([
  ['broth', ['stock', 'consomme', 'bouillon']],
  ['stock', ['broth', 'bouillon']],
  ['bouillon', ['broth', 'stock']],
  ['chile', ['chili', 'chilli', 'chily']],
  ['chili', ['chile', 'chilli', 'chily']],
  ['chilli', ['chile', 'chili', 'chily']],
  ['chily', ['chile', 'chili', 'chilli']],
  ['garbanzo', ['chickpea']],
  ['chickpea', ['garbanzo']],
  ['shrimp', ['prawn']],
  ['prawn', ['shrimp']],
]);

/** Letters that Unicode does not split into a base letter plus an accent. */
const SPECIAL_LETTERS: Readonly<Record<string, string>> = {
  'ł': 'l', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ı': 'i',
};

/** Lowercase and remove accents: "Consommé" -> "consomme", "Łazanki" -> "lazanki". */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}+/gu, '').toLocaleLowerCase('en-US')
    .replace(/[łøđðþæœßı]/g, letter => SPECIAL_LETTERS[letter]);
}

function splitWords(value: string): string[] {
  return foldText(value).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Light English plural folding, applied the same way to queries and recipes. */
export function stemWord(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`; // berries -> berry
  if (word.endsWith('ie') && word.length > 4) return `${word.slice(0, -2)}y`; // cookie -> cooky (= cookies)
  if (/(?:ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2); // peaches -> peach
  if (word.endsWith('oes')) return word.slice(0, -2); // potatoes -> potato
  if (/(?:ss|us|is)$/.test(word)) return word; // asparagus, hummus, swiss
  if (word.endsWith('s')) return word.slice(0, -1); // tacos -> taco
  return word;
}

function phraseTokens(words: string[]): string[] {
  const joined = ` ${words.join(' ')} `;
  const tokens: string[] = [];
  for (const [pattern, token] of PHRASES) {
    pattern.lastIndex = 0;
    if (pattern.test(joined)) tokens.push(token);
  }
  return tokens;
}

export interface ParsedQuery {
  terms: string[];
  /** True when the last term is still being typed and may be a word prefix. */
  partialLast: boolean;
}

/** Split a query into folded, de-duplicated search terms. */
export function queryTerms(query: string): ParsedQuery {
  const words = splitWords(query).filter(word => !STOP_WORDS.has(word));
  let joined = ` ${words.join(' ')} `;
  for (const [pattern, token] of PHRASES) joined = joined.replace(pattern, token);
  const terms = [...new Set(joined.split(' ').filter(Boolean))].slice(0, MAX_TERMS);
  const endsMidWord = /[\p{L}\p{N}]$/u.test(query);
  const last = terms.at(-1);
  return { terms, partialLast: endsMidWord && !!last && last === splitWords(query).at(-1) };
}

interface IndexedField {
  weight: number;
  stems: Set<string>;
  words: string[];
}

export interface IndexedRecipe {
  slug: string;
  title: string;
  /** Folded title used to break ties A-Z, computed once. */
  sortKey: string;
  titleKey: string;
  fields: IndexedField[];
  titleField: IndexedField;
}

export type SearchIndex = readonly IndexedRecipe[];

function indexField(text: string, weight: number): IndexedField {
  const words = splitWords(text);
  const all = [...words, ...phraseTokens(words)];
  return { weight, stems: new Set(all.map(stemWord)), words: [...new Set(all)] };
}

function titleKey(text: string): string {
  return splitWords(text).filter(word => !STOP_WORDS.has(word)).map(stemWord).join(' ');
}

/** Pre-process documents once so each keystroke only does lookups. */
export function buildSearchIndex(documents: readonly SearchDocument[]): SearchIndex {
  return documents.map(document => {
    const fields = (Object.keys(FIELD_WEIGHTS) as FieldName[]).map(name => {
      const value = document[name];
      return indexField(Array.isArray(value) ? value.join(' \n ') : value, FIELD_WEIGHTS[name]);
    });
    return {
      slug: document.slug,
      title: document.title,
      sortKey: titleSortKey(document.title),
      titleKey: titleKey(document.title),
      fields,
      titleField: fields[0],
    };
  });
}

function matchQuality(field: IndexedField, term: string, stem: string, synonyms: readonly string[], prefix: boolean): number {
  if (field.stems.has(stem)) return EXACT;
  if (synonyms.some(synonym => field.stems.has(synonym))) return SYNONYM;
  if (prefix && field.words.some(word => word.startsWith(term))) return PREFIX;
  return 0;
}

/**
 * Rank recipes for a query. Every term must match somewhere in a recipe.
 * Returns null when the query has no searchable words, meaning "show all".
 */
export function searchRecipes(index: SearchIndex, query: string): SearchResult[] | null {
  const { terms, partialLast } = queryTerms(query);
  if (!terms.length) return null;
  const prepared = terms.map((term, position) => {
    const stem = stemWord(term);
    return {
      term, stem,
      synonyms: SYNONYMS.get(stem) ?? [],
      prefix: partialLast && position === terms.length - 1 && term.length >= MIN_PREFIX_LENGTH,
    };
  });
  const queryKey = terms.map(stemWord).join(' ');
  const results: (SearchResult & { sortKey: string })[] = [];
  for (const recipe of index) {
    let score = 0;
    let allInTitle = true;
    let matchedAll = true;
    for (const { term, stem, synonyms, prefix } of prepared) {
      let best = 0;
      for (const field of recipe.fields) {
        const quality = matchQuality(field, term, stem, synonyms, prefix);
        best = Math.max(best, quality * field.weight);
      }
      if (best === 0) {
        matchedAll = false;
        break;
      }
      if (matchQuality(recipe.titleField, term, stem, synonyms, prefix) < SYNONYM) allInTitle = false;
      score += best;
    }
    if (!matchedAll) continue;
    if (allInTitle) score += ALL_TERMS_IN_TITLE_BONUS;
    if (recipe.titleKey === queryKey) score += EXACT_TITLE_BONUS;
    results.push({ slug: recipe.slug, score: Math.round(score * 100) / 100, sortKey: recipe.sortKey });
  }
  return results
    .toSorted((a, b) => b.score - a.score || compareKeys(a.sortKey, b.sortKey) || compareKeys(a.slug, b.slug))
    .map(({ slug, score }) => ({ slug, score }));
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A title folded for sorting: no accents, no case, no leading emoji or symbols. */
export function titleSortKey(title: string): string {
  return foldText(title).replace(/^[^a-z0-9]+/, '');
}

/** Accent- and case-insensitive A-Z comparison used for ties and the index page. */
export function compareTitles(a: string, b: string): number {
  return compareKeys(titleSortKey(a), titleSortKey(b));
}
