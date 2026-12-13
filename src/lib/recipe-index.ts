import { compareTitles, titleSortKey } from './recipe-search.ts';

export interface IndexItem {
  title: string;
  slug: string;
  publication_status?: 'draft' | 'published';
}

export interface IndexGroup<T extends IndexItem> {
  /** "A"-"Z", or "#" for titles that start with a number or symbol. */
  letter: string;
  items: T[];
}

export function initialOf(title: string): string {
  const first = titleSortKey(title).charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

/** Published items grouped by first letter, A-Z, with "#" first. */
export function groupByInitial<T extends IndexItem>(items: readonly T[]): IndexGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items.filter(item => item.publication_status !== 'draft').toSorted((a, b) => compareTitles(a.title, b.title))) {
    const letter = initialOf(item.title);
    groups.set(letter, [...groups.get(letter) ?? [], item]);
  }
  return [...groups].toSorted(([a], [b]) => (a === '#' ? -1 : b === '#' ? 1 : a.localeCompare(b)))
    .map(([letter, grouped]) => ({ letter, items: grouped }));
}
