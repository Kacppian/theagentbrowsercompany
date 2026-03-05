export interface UsabilityMap {
  site: string;
  lastCrawled: string;
  flows: Flow[];
}

export interface Flow {
  name: string;
  description: string;
  states: State[];
}

export interface State {
  name: string;
  description: string;
  url?: string;
  actions: Action[];
  data?: DataField[];
  gotchas?: string[];
}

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

export interface ExecutionPlan {
  intent: string;
  site: string;
  flow: string;
  steps: ExecutionStep[];
}

export interface ExecutionStep {
  state: string;
  action: Action;
  description: string;
}

export interface ExecutionResult {
  success: boolean;
  data?: Record<string, unknown>;
  steps: StepResult[];
  error?: string;
}

export interface StepResult {
  step: ExecutionStep;
  success: boolean;
  duration: number;
  error?: string;
  extracted?: Record<string, unknown>;
}
