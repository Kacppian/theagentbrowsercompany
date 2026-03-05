export interface BenchmarkTask {
  id: string;
  description: string;
  site: string;
  intent: string;
  params: Record<string, string>;
  /** How to verify the answer (human-readable) */
  verification: string;
  /** Expected answer pattern (regex or substring) for auto-checking */
  expectedPattern?: string;
}

export const BENCHMARK_TASKS: BenchmarkTask[] = [
  {
    id: "wiki-population",
    description: "Find the population of Tokyo on Wikipedia",
    site: "wikipedia.org",
    intent: "extract_article_info",
    params: { article: "Tokyo", query: "Tokyo" },
    verification: "Should return a population number (approximately 13-14 million for city proper)",
    expectedPattern: "\\d{1,2}[,.]\\d{3}",
  },
  {
    id: "hn-top-post",
    description: "What is the #1 post on Hacker News right now?",
    site: "news.ycombinator.com",
    intent: "get_top_posts",
    params: {},
    verification: "Should return the title of the current #1 post on HN front page",
  },
  {
    id: "github-most-starred",
    description: "Find the most starred Python repo on GitHub",
    site: "github.com",
    intent: "search_repos",
    params: { query: "stars:>1", language: "Python" },
    verification: "Should return a well-known Python repo (likely tensorflow, django, etc.)",
  },
  {
    id: "wiki-ml-paragraph",
    description: "Search Wikipedia for 'machine learning' and extract the first paragraph",
    site: "wikipedia.org",
    intent: "search_article",
    params: { query: "machine learning" },
    verification: "Should return the opening paragraph of the Machine Learning Wikipedia article",
    expectedPattern: "machine learning",
  },
  {
    id: "hn-high-score",
    description: "Find all posts on HN front page with >100 points",
    site: "news.ycombinator.com",
    intent: "filter_posts_by_score",
    params: {},
    verification: "Should return a list of posts, each with >100 points",
  },
];

export type BenchmarkVariant =
  | "browser-use"
  | "ours-lightpanda-maps"
  | "ours-chromium-maps"
  | "ours-lightpanda-nomaps";

export interface BenchmarkResult {
  taskId: string;
  variant: BenchmarkVariant;
  success: boolean;
  answer?: string;
  stepsCount: number;
  tokensUsed?: number;
  wallTimeMs: number;
  errors: string[];
  browser: "lightpanda" | "chromium";
  usedMaps: boolean;
}
