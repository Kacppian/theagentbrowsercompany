export interface Action {
  name: string;
  type: "click" | "fill" | "select" | "navigate" | "wait" | "extract";
  selector?: string;
  ariaLabel?: string;
  value?: string;
  transitions?: Record<string, string>;
  irreversible?: boolean;
}

export interface DataField {
  name: string;
  selector: string;
  type: "text" | "number" | "list" | "table";
}

export interface State {
  name: string;
  description: string;
  url?: string;
  actions: Action[];
  data?: DataField[];
  gotchas?: string[];
}

export interface Flow {
  name: string;
  description: string;
  states: State[];
}

export interface UsabilityMap {
  site: string;
  lastCrawled: string;
  flows: Flow[];
}

export interface PageSnapshot {
  url: string;
  title: string;
  headings: string[];
  links: Array<{ text: string; href: string }>;
  buttons: string[];
  inputs: Array<{ type: string; placeholder: string; ariaLabel: string }>;
  bodyText: string;
}

export interface CrawlResult {
  startUrl: string;
  site: string;
  pages: PageSnapshot[];
}

export type CrawlStatus = "queued" | "running" | "completed" | "failed";

export interface CrawlJob {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: CrawlStatus;
  input: {
    url: string;
    objectives: string;
    maxPages: number;
  };
  crawl?: CrawlResult;
  generatedMap?: UsabilityMap;
  error?: string;
}
