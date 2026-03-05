import type { Flow, ExecutionPlan, ExecutionStep, Action } from "./types.js";

export function generatePlan(
  intent: string,
  site: string,
  flow: Flow,
  params?: Record<string, string>
): ExecutionPlan {
  const steps: ExecutionStep[] = [];

  for (const state of flow.states) {
    for (const action of state.actions) {
      const resolvedAction = resolveParams(action, params);
      steps.push({
        state: state.name,
        action: resolvedAction,
        description: `[${state.name}] ${resolvedAction.name}`,
      });
    }
  }

  return {
    intent,
    site,
    flow: flow.name,
    steps,
  };
}

function resolveParams(
  action: Action,
  params?: Record<string, string>
): Action {
  if (!params) return action;

  const resolved = { ...action };
  if (resolved.value) {
    for (const [key, val] of Object.entries(params)) {
      resolved.value = resolved.value.replace(`{{${key}}}`, val);
    }
  }
  return resolved;
}
