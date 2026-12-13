import { matchesFilters } from '../lib/publication.ts';
import { buildSearchIndex, searchRecipes, type SearchDocument } from '../lib/recipe-search.ts';

const form = document.querySelector<HTMLFormElement>('#recipe-filters')!;
const search = document.querySelector<HTMLInputElement>('#recipe-search')!;
const cuisine = document.querySelector<HTMLSelectElement>('#cuisine')!;
const category = document.querySelector<HTMLSelectElement>('#category')!;
const ingredient = document.querySelector<HTMLSelectElement>('#ingredient')!;
const time = document.querySelector<HTMLSelectElement>('#time')!;
const status = document.querySelector<HTMLElement>('#results-status')!;
const noResults = document.querySelector<HTMLElement>('#no-results')!;
const list = document.querySelector<HTMLElement>('#recipe-list')!;
const documents = JSON.parse(document.querySelector('#recipe-search-data')!.textContent!) as SearchDocument[];
const index = buildSearchIndex(documents);
// Cards in their original, newest-first order; restored whenever the search is cleared.
const cards = [...list.querySelectorAll<HTMLElement>('[data-recipe-card]')].map(element => ({
  element,
  slug: element.dataset.slug!,
  data: JSON.parse(element.dataset.filter!) as Parameters<typeof matchesFilters>[0],
}));
let timer: ReturnType<typeof setTimeout>;

function update() {
  const query = search.value;
  const params = new URLSearchParams();
  for (const control of [search, cuisine, category, ingredient, time]) {
    if (control.value.trim()) params.set(control.name, control.value.trim());
  }
  history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  const ranked = searchRecipes(index, query);
  const rank = new Map(ranked?.map((result, position) => [result.slug, position]));
  const filters = {
    cuisine: cuisine.value, category: category.value, ingredient: ingredient.value,
    maxMinutes: time.value ? Number(time.value) : undefined,
  };
  const ordered = ranked
    ? cards.toSorted((a, b) => (rank.get(a.slug) ?? Infinity) - (rank.get(b.slug) ?? Infinity))
    : cards;
  let count = 0;
  for (const card of ordered) {
    const visible = (!ranked || rank.has(card.slug)) && matchesFilters(card.data, filters);
    card.element.hidden = !visible;
    if (visible) count++;
  }
  // Re-append only when the order actually changes, so focus and scroll stay put while typing.
  if (ordered.some((card, position) => list.children[position] !== card.element)) {
    list.append(...ordered.map(card => card.element));
  }
  status.textContent = `${count} ${count === 1 ? 'recipe' : 'recipes'}`;
  noResults.hidden = count !== 0;
}

function restore() {
  const params = new URLSearchParams(location.search);
  for (const control of [search, cuisine, category, ingredient, time]) {
    control.value = params.get(control.name) ?? '';
    if (control instanceof HTMLSelectElement && control.selectedIndex < 0) control.value = '';
  }
  update();
}
form.hidden = false;
document.querySelector<HTMLElement>('#browse-help')!.hidden = true;
form.addEventListener('submit', event => { event.preventDefault(); clearTimeout(timer); update(); });
form.addEventListener('input', event => {
  clearTimeout(timer);
  if (event.target instanceof HTMLSelectElement) update();
  else timer = setTimeout(update, 120);
});
form.addEventListener('reset', () => {
  clearTimeout(timer);
  setTimeout(update, 0);
});
window.addEventListener('popstate', restore);
restore();
