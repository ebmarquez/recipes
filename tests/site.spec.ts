import { test, expect } from '@playwright/test';
import { readRecipes } from '../src/lib/read-recipes.ts';
import { readSources, publishedSources } from '../src/lib/sources.ts';
import { publishedRecipes } from '../src/lib/publication.ts';
import { canonicalUrl, publicPages, SITE_BASE } from '../src/lib/site.ts';
import { readBlog, publishedPosts } from '../src/lib/blog.ts';
import { groupByInitial } from '../src/lib/recipe-index.ts';
import { publishedFixtures, sourceFixtures, blogFixtures, HIDDEN_BLOG, BLOG_QUERY, RANKING_QUERY, HIDDEN_RECIPE, INGREDIENT_QUERY, EXTERNAL_QUERY, TEST_URL, BLOG_PHOTO, RECIPE_PHOTO, HIDDEN_PHOTO, UNUSED_PHOTO } from './build-fixtures.ts';

const originals = publishedRecipes(await readRecipes());
const recipes = [...originals, ...publishedFixtures];
const sources = publishedSources([...await readSources(), ...sourceFixtures]);
const posts = publishedPosts([...await readBlog(), ...blogFixtures]);
const cards = '[data-recipe-card]:visible';
const recipePaths = recipes.map(({ data }) => `${data.slug}/`);
const allPaths = ['./', 'all-recipes/', 'sources/', 'blog/', 'search/', ...recipePaths, ...posts.map(post => `blog/${post.data.slug}/`)];
const knownQuick = recipes.filter(({ data }) => data.total_minutes !== null && data.total_minutes <= 30);
const strongSoup = recipes.filter(({ data }) =>
  /\bsoups?\b/i.test([data.title, data.category, ...data.tags, ...data.main_ingredients].join(' ')));
const visibleUrls = (page: import('@playwright/test').Page) => page.locator(cards).evaluateAll(elements =>
  elements.map(element => element.getAttribute('data-url')!));
const fixtureUrl = (slug: string) => `${SITE_BASE}${slug}/`;
/** Type into the homepage search and wait until the debounced update has run (it writes ?q= to the address). */
async function searchFor(page: import('@playwright/test').Page, query: string) {
  await page.getByLabel('Search recipes & ingredients').fill(query);
  await page.waitForFunction(expected => (new URLSearchParams(location.search).get('q') ?? '') === expected, query.trim());
}

test('published photos load with alt text, captions and credit while draft and unused images return 404', async ({ page, request, browser }) => {
  for (const [path, filename, alt] of [
    ['blog/test-build-kitchen-note/', BLOG_PHOTO, 'Synthetic blog photo'],
    ['test-build-variable-soup/', RECIPE_PHOTO, 'Synthetic recipe photo'],
  ]) {
    await page.goto(path);
    const image = page.getByRole('img', { name: alt });
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveAttribute('src', `${SITE_BASE}photos/${filename}`);
    await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('.photo-credit')).toHaveText('Synthetic image for testing.');
    const response = await request.get(`photos/${filename}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/webp');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  for (const name of [HIDDEN_PHOTO, UNUSED_PHOTO]) {
    expect((await request.get(`photos/${name}`)).status()).toBe(404);
  }
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const reading = await context.newPage();
    await reading.goto(`${TEST_URL}blog/test-build-kitchen-note/`);
    const image = reading.getByRole('img', { name: 'Synthetic blog photo' });
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(reading.locator('.photo-caption')).toHaveText('Photo caption fixture.');
  } finally {
    await context.close();
  }
});

test('homepage links to the blog without post previews on desktop, mobile, and without JavaScript', async ({ browser }) => {
  for (const [width, javaScriptEnabled] of [[1280, true], [390, true], [390, false]] as const) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, javaScriptEnabled });
    try {
      const page = await context.newPage();
      await page.goto(TEST_URL);
      const link = page.getByRole('link', { name: 'Read the blog', exact: true });
      await expect(link).toHaveAttribute('href', `${SITE_BASE}blog/`);
      await expect(link).toBeInViewport();
      await expect(page.getByRole('navigation').getByRole('link', { name: 'Blog', exact: true })).toHaveAttribute('href', `${SITE_BASE}blog/`);
      await expect(page.locator('[data-blog-card]')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Latest from the kitchen', exact: true })).toHaveCount(0);
      await expect(page.locator(`a[href^="${SITE_BASE}blog/"]:not([href="${SITE_BASE}blog/"])`)).toHaveCount(0);
      await expect(page.locator('#recipe-list [data-recipe-card]')).toHaveCount(recipes.length);
      await link.click();
      await expect(page).toHaveURL(`${TEST_URL}blog/`);
      await page.getByRole('link', { name: 'Synthetic kitchen note', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Synthetic kitchen note', exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test('recipe search ranks title, category and tag matches above incidental mentions', async ({ page }) => {
  await page.goto('./');
  await searchFor(page, 'soup');
  await expect(page.locator(cards).first()).toBeVisible();
  const urls = await visibleUrls(page);
  expect(urls.length).toBeGreaterThanOrEqual(strongSoup.length);
  expect(new Set(urls.slice(0, strongSoup.length))).toEqual(new Set(strongSoup.map(({ data }) => fixtureUrl(data.slug))));
});

test('E1 a singular word finds plural recipes, with title matches ranked first', async ({ page }) => {
  await page.goto('./');
  await searchFor(page, RANKING_QUERY);
  await expect(page.locator(`[data-url="${fixtureUrl('test-build-rice-bowl')}"]`)).toBeVisible();
  const urls = await visibleUrls(page);
  const titled = urls.indexOf(fixtureUrl('test-build-crispy-tacos'));
  const ingredientOnly = urls.indexOf(fixtureUrl('test-build-rice-bowl'));
  expect(titled).toBeGreaterThanOrEqual(0);
  expect(titled).toBeLessThan(ingredientOnly);
  const titles = await page.locator(`${cards} h3`).allTextContents();
  const firstNonTitle = titles.findIndex(title => !/\btacos?\b/i.test(title));
  expect(titles.slice(firstNonTitle).some(title => /\btacos?\b/i.test(title))).toBe(false);
  await expect(page.getByRole('status')).toHaveText(`${urls.length} ${urls.length === 1 ? 'recipe' : 'recipes'}`);
});

test('E2 clearing the search restores the original order and count', async ({ page }) => {
  await page.goto('./');
  const original = await visibleUrls(page);
  expect(original).toHaveLength(recipes.length);
  await searchFor(page, RANKING_QUERY);
  await expect(page.getByRole('status')).not.toHaveText(`${recipes.length} recipes`);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('status')).toHaveText(`${recipes.length} recipes`);
  expect(await visibleUrls(page)).toEqual(original);
  await searchFor(page, RANKING_QUERY);
  await searchFor(page, '');
  await expect(page.getByRole('status')).toHaveText(`${recipes.length} recipes`);
  expect(await visibleUrls(page)).toEqual(original);
});

test('E3 a search in the address survives reload and back navigation', async ({ page }) => {
  await page.goto(`./?q=${RANKING_QUERY}`);
  await expect(page.getByLabel('Search recipes & ingredients')).toHaveValue(RANKING_QUERY);
  const ranked = await visibleUrls(page);
  expect(ranked.indexOf(fixtureUrl('test-build-crispy-tacos'))).toBeLessThan(ranked.indexOf(fixtureUrl('test-build-rice-bowl')));
  await page.reload();
  expect(await visibleUrls(page)).toEqual(ranked);
  await page.goto('./?q=soup');
  await page.goBack();
  await expect(page.getByLabel('Search recipes & ingredients')).toHaveValue(RANKING_QUERY);
  expect(await visibleUrls(page)).toEqual(ranked);
});

test('E4 result counts are announced and an empty search explains itself', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  await searchFor(page, 'qzxnothingmatches');
  await expect(page.getByRole('status')).toHaveText('0 recipes');
  await expect(page.getByText('No recipes match.', { exact: false })).toBeVisible();
  await searchFor(page, 'Synthetic crispy tacos');
  await expect(page.getByRole('status')).toHaveText(/^\d+ recipes?$/);
  await expect(page.locator(cards).first()).toHaveAttribute('data-url', fixtureUrl('test-build-crispy-tacos'));
  await expect(page.getByText('No recipes match.', { exact: false })).toBeHidden();
});

test('E5 search and filters work together', async ({ page }) => {
  await page.goto('./');
  await searchFor(page, 'synthetic');
  await page.getByLabel('Cuisine', { exact: true }).selectOption('Fixture Mexican');
  const expected = publishedFixtures.filter(({ data }) => data.cuisine === 'Fixture Mexican').map(({ data }) => fixtureUrl(data.slug));
  await expect(page.locator(cards)).toHaveCount(expected.length);
  expect(new Set(await visibleUrls(page))).toEqual(new Set(expected));
  await searchFor(page, RANKING_QUERY);
  expect(new Set(await visibleUrls(page))).toEqual(new Set([fixtureUrl('test-build-crispy-tacos'), fixtureUrl('test-build-rice-bowl')]));
});

test('E6 the A-Z index lists every published recipe in order with working letter links', async ({ page, request }) => {
  await page.goto('all-recipes/');
  await expect(page).toHaveTitle('All recipes A-Z | The Everyday Table');
  const items = page.locator('[data-index-item] a');
  await expect(items).toHaveCount(recipes.length);
  const titles = await items.allTextContents();
  // Order and grouping rules are unit-tested (I1); here the page must follow them for real content.
  expect(titles).toEqual(groupByInitial(recipes.map(({ data }) => data)).flatMap(group => group.items.map(item => item.title)));
  expect(await page.content()).not.toContain(HIDDEN_RECIPE);
  for (const href of await items.evaluateAll(links => links.map(link => link.getAttribute('href')!))) {
    expect((await request.get(href)).status(), href).toBe(200);
  }
  const jump = page.getByRole('navigation', { name: 'Jump to letter' }).getByRole('link', { name: 'S', exact: true });
  await jump.click();
  await expect(page).toHaveURL(/#letter-s$/);
  await expect(page.locator('#letter-s')).toBeInViewport();
});

test('E7 the A-Z index and the home list work without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(`${TEST_URL}all-recipes/`);
    await expect(page.locator('[data-index-item]')).toHaveCount(recipes.length);
    await page.getByRole('navigation', { name: 'Jump to letter' }).getByRole('link', { name: 'S', exact: true }).click();
    await expect(page).toHaveURL(/#letter-s$/);
    await page.goto(TEST_URL);
    await expect(page.locator('#recipe-list [data-recipe-card]:visible')).toHaveCount(recipes.length);
  } finally {
    await context.close();
  }
});

test('E8 every page links to the A-Z index from the main navigation, reachable by keyboard', async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of allPaths) {
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'All recipes A-Z', exact: true }))
      .toHaveAttribute('href', `${SITE_BASE}all-recipes/`);
  }
  await page.goto('./');
  const link = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'All recipes A-Z', exact: true });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${TEST_URL}all-recipes/`);
});

test('E9 site-wide search lists results in Pagefind relevance order', async ({ page }) => {
  await page.goto(`search/?q=${INGREDIENT_QUERY}`);
  await expect(page.getByRole('status')).toHaveText('2 results');
  const expected = await page.evaluate(async query => {
    const pagefind = await import(`${location.pathname.replace(/search\/$/, '')}pagefind/pagefind.js`);
    const search = await pagefind.search(query);
    const data = await Promise.all(search.results.map((result: { data(): Promise<{ url: string }> }) => result.data()));
    return data.map(item => new URL(item.url, location.origin).pathname);
  }, INGREDIENT_QUERY);
  expect(await page.locator('[data-search-card]:visible').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-url')))).toEqual(expected);
});

test('E10 search and the A-Z index fit a 375px phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await searchFor(page, RANKING_QUERY);
  await expect(page.locator(cards).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('all-recipes/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('blog navigation, chronology, and recipe references use only published posts', async ({ page, request }) => {
  await page.goto('./');
  await expect(page.getByRole('link', { name: 'Local drafts', exact: true })).toHaveCount(0);
  for (const path of ['local-drafts/', `local-drafts/blog/${HIDDEN_BLOG}/`, `local-drafts/photos/${HIDDEN_PHOTO}`]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  await expect(page.locator('[data-blog-card]')).toHaveCount(0);
  await page.getByRole('navigation').getByRole('link', { name: 'Blog', exact: true }).click();
  await expect(page).toHaveURL(`${TEST_URL}blog/`);
  const links = page.locator('[data-blog-card] h2 a');
  await expect(links).toHaveCount(posts.length);
  expect(await links.allTextContents()).toEqual(posts.map(post => post.data.title));
  await page.getByRole('link', { name: 'Synthetic kitchen note', exact: true }).click();
  await expect(page.locator('[data-blog-page]')).toBeVisible();
  await expect(page.locator('time')).toHaveAttribute('datetime', '2026-09-17');
  await expect(page.getByRole('region', { name: 'Featured recipe' })).toContainText('Synthetic thirty-minute main');
  await expect(page.getByRole('link', { name: 'Recipe directions' })).toHaveAttribute('href', `${SITE_BASE}test-build-thirty-minute-main/#directions`);
  await expect(page.getByRole('link', { name: 'Earlier note' })).toHaveAttribute('href', `${SITE_BASE}blog/test-build-earlier-note/`);
  await expect(page.locator('.recipe-body')).toContainText('Future post');
  await expect(page.locator('.recipe-body')).toContainText('Future dish');
  await expect(page.getByRole('link', { name: 'Future post' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Future dish' })).toHaveCount(0);
  expect(await page.content()).not.toContain(HIDDEN_BLOG);
  expect(await page.content()).not.toContain(HIDDEN_RECIPE);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect((await request.get(`blog/${HIDDEN_BLOG}/`)).status()).toBe(404);
  await page.getByRole('link', { name: 'Earlier note' }).click();
  await expect(page.getByRole('region', { name: 'Featured recipe' })).toHaveCount(0);
});

test('site-wide Pagefind search finds blog body and recipe ingredients without changing recipe filters', async ({ page }) => {
  await page.goto(`search/?q=${BLOG_QUERY}`);
  await expect(page.getByRole('status')).toHaveText('1 result');
  await expect(page.locator('[data-search-card]:visible')).toContainText('Synthetic kitchen note');
  await page.reload();
  await expect(page.getByLabel('Search recipes and blog posts', { exact: true })).toHaveValue(BLOG_QUERY);
  await expect(page.getByRole('status')).toHaveText('1 result');
  await page.getByLabel('Search recipes and blog posts', { exact: true }).fill(INGREDIENT_QUERY);
  await expect(page.getByRole('status')).toHaveText('2 results');
  for (const query of ['DRAFTBLOGBODYSENTINEL', 'DRAFTBLOGTITLESENTINEL', EXTERNAL_QUERY]) {
    await page.getByLabel('Search recipes and blog posts', { exact: true }).fill(query);
    await expect(page.getByRole('status')).toHaveText('0 results');
  }
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.locator('[data-search-card]:visible')).toHaveCount(recipes.length + posts.length);
  await page.goto(`./?q=${BLOG_QUERY}`);
  await expect(page.getByRole('status')).toHaveText('0 recipes');
});

test('site search failures show an explicit fallback and blog reading works without JavaScript', async ({ page, browser }) => {
  await page.route('**/pagefind/**', route => route.abort());
  await page.goto('search/');
  await page.getByLabel('Search recipes and blog posts', { exact: true }).fill(BLOG_QUERY);
  await expect(page.getByRole('alert')).toContainText('Search is unavailable');
  await expect(page.getByRole('status')).toContainText('search unavailable');
  await expect(page.locator('[data-search-card]:visible')).toHaveCount(recipes.length + posts.length);
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const reading = await context.newPage();
    await reading.goto(`${TEST_URL}blog/`);
    await reading.getByRole('link', { name: 'Synthetic kitchen note', exact: true }).click();
    await expect(reading.getByRole('heading', { name: 'Synthetic kitchen note', exact: true })).toBeVisible();
    await reading.getByRole('link', { name: 'Recipe directions' }).click();
    await expect(reading.locator('#directions')).toBeVisible();
    await reading.goto(`${TEST_URL}search/`);
    await expect(reading.locator('#site-search-fallback')).toBeVisible();
    await expect(reading.getByRole('search')).toBeHidden();
    await expect(reading.locator('[data-search-card]:visible')).toHaveCount(recipes.length + posts.length);
  } finally {
    await context.close();
  }
});

test('recipe metadata search finds ingredients without searching source references', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveTitle('The Everyday Table');
  await expect(page.locator(cards)).toHaveCount(recipes.length);
  await page.getByLabel('Search recipes & ingredients').fill('Shabu-Shabu Beef');
  await expect(page.locator(cards)).toHaveCount(2);
  expect((await page.locator(cards).evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-url')).sort()
  ))).toEqual([
    `${SITE_BASE}chicken-miso-ramen/`,
    `${SITE_BASE}quick-beef-bok-choy-miso-noodle-soup/`,
  ]);
  await page.getByLabel('Search recipes & ingredients').fill(EXTERNAL_QUERY);
  await expect(page.getByRole('status')).toHaveText('0 recipes');
});

test('known-time filters exclude null/over-threshold values and combine with other filters', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Known total time').selectOption('30');
  await expect(page.locator(cards)).toHaveCount(knownQuick.length);
  for (const slug of ['test-build-variable-soup', 'test-build-long-main']) {
    await expect(page.locator(`[data-url="${SITE_BASE}${slug}/"]`)).toBeHidden();
  }
  for (const slug of ['test-build-zero-cook-side', 'test-build-thirty-minute-main']) {
    await expect(page.locator(`[data-url="${SITE_BASE}${slug}/"]`)).toBeVisible();
  }
  await page.getByLabel('Cuisine', { exact: true }).selectOption('Fixture Japanese');
  await page.getByLabel('Category', { exact: true }).selectOption('Fixture Main');
  await page.getByLabel('Main ingredient').selectOption('Carrot');
  await expect(page.locator(cards)).toHaveCount(1);
  await expect(page.locator(cards)).toHaveAttribute('data-url', `${SITE_BASE}test-build-thirty-minute-main/`);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator(cards)).toHaveCount(recipes.length);
  await page.getByLabel('Category', { exact: true }).selectOption('Fixture Soup');
  await expect(page.locator(cards)).toHaveCount(1);
  await page.getByLabel('Known total time').selectOption('30');
  await expect(page.locator(cards)).toHaveCount(0);
  await expect(page.getByText('No recipes match.', { exact: false })).toBeVisible();
});

test('category and cuisine options reflect the entire published collection', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('./');
  for (const [name, key] of [['Cuisine', 'cuisine'], ['Category', 'category']] as const) {
    const expected = [...new Set(recipes.map(recipe => recipe.data[key]))].sort((a, b) => a.localeCompare(b));
    expect(expected.length).toBeGreaterThan(1);
    expect(await page.getByLabel(name, { exact: true }).locator('option').evaluateAll(options =>
      options.map(option => (option as HTMLOptionElement).value).filter(Boolean))).toEqual(expected);
    for (const value of expected) {
      await page.getByLabel(name, { exact: true }).selectOption(value);
      await expect(page.locator(cards)).toHaveCount(recipes.filter(recipe => recipe.data[key] === value).length);
    }
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.locator(cards)).toHaveCount(recipes.length);
  }
});

test('search and filter state survives reload', async ({ page }) => {
  await page.goto('./?q=Synthetic+thirty-minute+main&time=30');
  await expect(page.getByRole('status')).toHaveText('1 recipe');
  await page.getByLabel('Category', { exact: true }).selectOption('Fixture Main');
  await expect(page).toHaveURL(/category=Fixture\+Main/);
  await page.reload();
  await expect(page.getByLabel('Search recipes & ingredients')).toHaveValue('Synthetic thirty-minute main');
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Fixture Main');
  await expect(page.locator(cards)).toHaveCount(1);
});

test('draft recipes and source references never expose routes, links or searchable data', async ({ page, request }) => {
  expect((await request.get(`${HIDDEN_RECIPE}/`)).status()).toBe(404);
  expect((await request.get('test-build-hidden-source/')).status()).toBe(404);
  await page.goto('test-build-variable-soup/');
  await expect(page.getByText('Future recipe', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Future recipe' })).toHaveCount(0);
  expect(await page.content()).not.toContain(HIDDEN_RECIPE);
  await page.goto('./');
  for (const query of ['DRAFTRECIPEBODYSENTINEL', 'DRAFTSOURCETITLESENTINEL']) {
    await page.getByLabel('Search recipes & ingredients').fill(query);
    await expect(page.getByRole('status')).toHaveText('0 recipes');
  }
  await page.goto('sources/');
  expect(await page.content()).not.toContain('DRAFTSOURCE');
  expect(await page.content()).not.toContain('test-build-hidden-source');
});

test('source library credits originals and links to published adaptations without copying methods', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('navigation').getByRole('link', { name: 'Source library' }).click();
  await expect(page).toHaveURL(`${TEST_URL}sources/`);
  await expect(page.getByRole('heading', { name: 'Source library', exact: true })).toBeVisible();
  await expect(page.getByText('These are external references', { exact: false })).toBeVisible();
  await expect(page.getByText('Publishers control availability and may require sign-in or a subscription.', { exact: false })).toBeVisible();
  const sourceCards = page.locator('[data-source-card]');
  await expect(sourceCards).toHaveCount(sources.length);
  for (const [index, source] of sources.entries()) {
    const card = sourceCards.nth(index);
    await expect(card.locator('h2 a')).toHaveAttribute('href', source.source_url);
    const adaptation = card.getByRole('link', { name: 'Read this adaptation', exact: true });
    if (recipes.some(recipe => recipe.data.slug === source.slug)) {
      await expect(adaptation).toHaveAttribute('href', `${SITE_BASE}${source.slug}/`);
    } else {
      await expect(adaptation).toHaveCount(0);
    }
    await expect(card).toContainText(`Source: ${source.source_name}`);
    await expect(card).toContainText(source.description);
    await expect(card).toContainText('External reference');
    await expect(card.locator('input, ol, table, .recipe-body, [data-recipe-page]')).toHaveCount(0);
  }
  await expect(page.locator('[data-pagefind-body], [data-recipe-card]')).toHaveCount(0);
});

test('recipe controls preserve numbered step headings, labeled ingredients, dates and print', async ({ page }) => {
  await page.goto('test-build-thirty-minute-main/');
  await page.getByRole('link', { name: 'Jump to ingredients' }).click();
  await expect(page).toHaveURL(/#ingredients$/);
  expect(await page.locator('#ingredients').evaluate(element => element.getBoundingClientRect().top)).toBeLessThan(50);
  const checkboxes = page.getByRole('checkbox');
  await expect(checkboxes).toHaveCount(2);
  await page.getByLabel(`1 spoon ${INGREDIENT_QUERY}`, { exact: true }).check();
  for (const checkbox of await checkboxes.all()) {
    expect(await checkbox.evaluate(element => {
      const input = element as HTMLInputElement;
      return input.labels?.length === 1 && !!input.labels[0].textContent?.trim();
    })).toBe(true);
  }
  expect(await page.locator('.recipe-body').evaluate(element => {
    let section = '';
    for (const node of element.children) {
      if (node.tagName === 'H2') section = node.id;
      if (node.querySelector('input[type="checkbox"]') && section !== 'ingredients') return false;
    }
    return true;
  })).toBe(true);
  await page.getByRole('link', { name: 'Jump to directions' }).click();
  await expect(page).toHaveURL(/#directions$/);
  await expect(page.getByRole('heading', { name: 'Step 1: Combine' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Step 2: Finish' })).toBeVisible();
  await expect(page.getByText('4-6 servings', { exact: true })).toBeVisible();
  await expect(page.locator('time')).toHaveAttribute('datetime', '2026-09-14');
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  await page.evaluate(() => { window.print = () => { document.documentElement.dataset.printCalled = 'true'; }; });
  await page.getByRole('button', { name: 'Print recipe' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-called', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.locator('.recipe-actions')).toBeHidden();
  await expect(page.locator('#ingredients')).toBeVisible();
  await expect(page.locator('#directions')).toBeVisible();
  expect(await page.locator('.ingredient label').first().evaluate(element => getComputedStyle(element).textDecorationLine)).toBe('none');
  const pdf = await page.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
});

test('every public page has the correct canonical, social metadata and working same-origin links', async ({ page, request }) => {
  test.setTimeout(90_000);
  const checked = new Set<string>();
  for (const path of allPaths) {
    expect((await page.goto(path))?.status()).toBe(200);
    const pathname = new URL(page.url()).pathname;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonicalUrl(pathname));
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonicalUrl(pathname));
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', await page.title());
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content',
      (await page.locator('meta[name="description"]').getAttribute('content'))!);
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    const caveat = 'A personal collection of recipes I have made or want to make. Sources are credited and linked where known; not every recipe has been tested.';
    await expect(page.locator('.site-footer .collection-note')).toHaveText(caveat);
    await expect(page.locator('.site-footer .collection-note')).toBeVisible();
    if (path === './') await expect(page.locator('.hero .collection-note')).toHaveText(caveat);
    const recipe = recipes.find(item => pathname === `${SITE_BASE}${item.data.slug}/`);
    if (recipe) {
      const credit = page.locator('.recipe-header .source-credit');
      await expect(credit).toHaveText(`Source: ${recipe.data.source_name}`);
      if (recipe.data.source_url) await expect(credit.getByRole('link')).toHaveAttribute('href', recipe.data.source_url);
    }
    if (recipe?.data.date_published) await expect(page.locator('time')).toHaveAttribute('datetime', recipe.data.date_published);
    const links = await page.locator('a[href^="/"], link[href^="/"], script[src^="/"]').evaluateAll(elements =>
      [...new Set(elements.map(element => element.getAttribute('href') ?? element.getAttribute('src')!))]);
    for (const link of links) {
      expect(link.startsWith(SITE_BASE)).toBe(true);
      expect(link.startsWith('/recipes/')).toBe(false);
      if (checked.has(link)) continue;
      expect((await request.get(link)).status(), link).toBe(200);
      checked.add(link);
    }
  }
});

test('sitemap and robots include only real public pages, and 404 stays noindex', async ({ page, request }) => {
  const sitemap = await request.get('sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type']).toContain('xml');
  const xml = await sitemap.text();
  const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  expect(locations).toEqual(publicPages(recipes, posts).map(item => item.url));
  for (const forbidden of ['404', HIDDEN_RECIPE, 'test-build-hidden-source', 'test-build-public-source']) {
    expect(xml).not.toContain(forbidden);
  }
  const robots = await request.get('robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain(`Sitemap: ${canonicalUrl(`${SITE_BASE}sitemap.xml`)}`);
  expect(await robots.text()).toContain(`Allow: ${SITE_BASE}`);
  expect((await page.goto('not-a-real-recipe/'))?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

test('no-JavaScript reading, ingredient checking, source navigation and print remain usable', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto(TEST_URL);
    await expect(page.locator(cards)).toHaveCount(recipes.length);
    await expect(page.getByText('All recipes are listed below.', { exact: false })).toBeVisible();
    await expect(page.getByRole('search')).toBeHidden();
    await page.getByRole('link', { name: 'Synthetic no-cook side', exact: true }).click();
    await page.getByRole('link', { name: 'Jump to directions' }).click();
    await expect(page).toHaveURL(/#directions$/);
    await page.getByRole('checkbox').first().check();
    await expect(page.getByRole('checkbox').first()).toBeChecked();
    await expect(page.getByText('0 minutes', { exact: true })).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#directions')).toBeVisible();
    await expect(page.locator('.site-header')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('navigation').getByRole('link', { name: 'Source library' }).click();
    await expect(page.locator('[data-source-card]')).toHaveCount(sources.length);
  } finally {
    await context.close();
  }
});

test('all pages fit 390px without sideways scroll and offer keyboard focus', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of allPaths) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    expect(await page.getByRole('link', { name: 'Skip to content' }).evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid');
    if (path === 'sources/') await page.screenshot({ path: testInfo.outputPath('sources-mobile.png'), fullPage: true });
  }
});
