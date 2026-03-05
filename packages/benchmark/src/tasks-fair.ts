export interface FairBenchmarkTask {
  id: string;
  question: string;
  site: string;
  /** Expected answer pattern (regex) for quick auto-checking */
  expectedAnswer: RegExp;
}

export interface FairBenchmarkResult {
  taskId: string;
  variant: "browser-use" | "ours-maps-llm" | "ours-llm-fallback";
  answer: string;
  answerQuality: number; // 0-3 judge score
  inputTokens: number;
  outputTokens: number;
  wallTimeMs: number;
  stepsCount: number;
  success: boolean;
  errors: string[];
}

export const FAIR_TASKS: FairBenchmarkTask[] = [
  {
    id: "wiki-population",
    question: "What is the population of Tokyo?",
    site: "wikipedia.org",
    expectedAnswer: /\d{1,2}[,.\s]\d{3}/,
  },
  {
    id: "hn-top-post",
    question: "What is the #1 post on Hacker News right now?",
    site: "news.ycombinator.com",
    expectedAnswer: /.{10,}/, // any substantial answer
  },
  {
    id: "github-most-starred",
    question:
      "What is the most starred Python repository on GitHub?",
    site: "github.com",
    expectedAnswer: /.{5,}/, // any repo name
  },
  {
    id: "wiki-ml-paragraph",
    question:
      "Search Wikipedia for 'machine learning' and give me the first paragraph of the article.",
    site: "wikipedia.org",
    expectedAnswer: /machine learning/i,
  },
  {
    id: "hn-high-score",
    question:
      "What posts on the Hacker News front page have more than 100 points? List their titles and scores.",
    site: "news.ycombinator.com",
    expectedAnswer: /\d{3,}/, // should contain 3+ digit numbers (scores >100)
  },
];

/** Tasks for sites with no maps — tests LLM fallback browsing */
export const FALLBACK_TASKS: FairBenchmarkTask[] = [
  {
    id: "reddit-top",
    question: "What is the top post on Reddit right now?",
    site: "old.reddit.com",
    expectedAnswer: /.{10,}/, // any substantial answer
  },
  {
    id: "stackoverflow-question",
    question:
      "What is the highest voted question on the StackOverflow homepage right now?",
    site: "stackoverflow.com",
    expectedAnswer: /.{10,}/,
  },
];
