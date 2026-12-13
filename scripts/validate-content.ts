import { readRecipes } from '../src/lib/read-recipes.ts';
import { publishedRecipes } from '../src/lib/publication.ts';
import { readSources, publishedSources } from '../src/lib/sources.ts';
import { readBlog, publishedPosts } from '../src/lib/blog.ts';
import { checkVocabulary } from '../src/lib/vocabulary.ts';

try {
  const recipes = await readRecipes();
  const sources = await readSources();
  const posts = await readBlog(undefined, recipes);
  const vocabulary = checkVocabulary(recipes);
  if (vocabulary.length) throw new Error(`Recipe vocabulary problems:\n- ${vocabulary.join('\n- ')}`);
  console.log(`Validated ${recipes.length} recipes (${publishedRecipes(recipes).length} published), ${posts.length} blog posts (${publishedPosts(posts).length} published), and ${sources.length} source references (${publishedSources(sources).length} published).`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
