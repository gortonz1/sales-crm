import {
  asDate,
  asNumber,
  asText,
  columnOptions,
  customValue,
  type BoardColumn,
} from "@/lib/columns";
import type { Json } from "@/lib/supabase/database.types";

export const FLOW_ACTION = "flow";
export const TRIGGER_NODE = "trigger";
export const FLOW_MAX_STEPS = 40;
export const FLOW_MAX_EDGES = 120;
export const ITEM_NAME = "__item__";

export type StepKind =
  | "condition"
  | "set_cell"
  | "send_email"
  | "send_sms"
  | "ai_extract";
export type FlowHandle = "next" | "yes" | "no";
export type Point = { x: number; y: number };

export type FlowStep = Point & {
  id: string;
  kind: StepKind;
  config: Record<string, Json>;
};
export type FlowEdge = {
  id: string;
  from: string;
  handle: FlowHandle;
  to: string;
};
export type Flow = { trigger: Point; steps: FlowStep[]; edges: FlowEdge[] };

export const STEP_KINDS: StepKind[] = [
  "condition",
  "set_cell",
  "ai_extract",
  "send_email",
  "send_sms",
];

const isRecord = (value: unknown): value is Record<string, Json> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isKind = (value: unknown): value is StepKind =>
  STEP_KINDS.includes(value as StepKind);

const isHandle = (value: unknown): value is FlowHandle =>
  value === "next" || value === "yes" || value === "no";

const coord = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;

export const isFlow = (automation: { action: string }) =>
  automation.action === FLOW_ACTION;

export function parseFlow(config: Json): Flow {
  const root = isRecord(config) && isRecord(config.flow) ? config.flow : {};
  const trigger = isRecord(root.trigger)
    ? { x: coord(root.trigger.x), y: coord(root.trigger.y) }
    : { x: 0, y: 0 };
  const steps: FlowStep[] = Array.isArray(root.steps)
    ? root.steps.flatMap((raw) =>
        isRecord(raw) && typeof raw.id === "string" && isKind(raw.kind)
          ? [
              {
                id: raw.id,
                kind: raw.kind,
                x: coord(raw.x),
                y: coord(raw.y),
                config: isRecord(raw.config) ? raw.config : {},
              },
            ]
          : [],
      )
    : [];
  const known = new Set([TRIGGER_NODE, ...steps.map((step) => step.id)]);
  const edges: FlowEdge[] = Array.isArray(root.edges)
    ? root.edges.flatMap((raw) =>
        isRecord(raw) &&
        typeof raw.id === "string" &&
        typeof raw.from === "string" &&
        typeof raw.to === "string" &&
        isHandle(raw.handle) &&
        known.has(raw.from) &&
        known.has(raw.to) &&
        raw.to !== TRIGGER_NODE
          ? [{ id: raw.id, from: raw.from, to: raw.to, handle: raw.handle }]
          : [],
      )
    : [];
  return { trigger, steps, edges };
}

export function serialiseFlow(flow: Flow): Json {
  return {
    version: 1,
    trigger: { x: flow.trigger.x, y: flow.trigger.y },
    steps: flow.steps.map((step) => ({
      id: step.id,
      kind: step.kind,
      x: Math.round(step.x),
      y: Math.round(step.y),
      config: step.config,
    })),
    edges: flow.edges.map((edge) => ({
      id: edge.id,
      from: edge.from,
      handle: edge.handle,
      to: edge.to,
    })),
  };
}

export function childrenOf(flow: Flow, from: string, handle: FlowHandle) {
  return flow.edges
    .filter((edge) => edge.from === from && edge.handle === handle)
    .flatMap((edge) => flow.steps.filter((step) => step.id === edge.to))
    .sort((a, b) => a.x - b.x || a.y - b.y);
}

export function reachableSteps(flow: Flow) {
  const seen = new Set<string>();
  const queue = [TRIGGER_NODE];
  while (queue.length) {
    const from = queue.shift() as string;
    for (const edge of flow.edges) {
      if (edge.from !== from || seen.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push(edge.to);
    }
  }
  return seen;
}

export function wouldLoop(flow: Pick<Flow, "edges">, from: string, to: string) {
  if (from === to) return true;
  const queue = [to];
  const seen = new Set<string>();
  while (queue.length) {
    const current = queue.shift() as string;
    if (current === from) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of flow.edges)
      if (edge.from === current) queue.push(edge.to);
  }
  return false;
}

export type FlowTarget = { columnId: string; kind: "set_cell" | "ai_extract" };

export function flowTargets(config: Json): FlowTarget[] {
  return parseFlow(config).steps.flatMap((step): FlowTarget[] => {
    if (step.kind === "set_cell" && typeof step.config.column_id === "string")
      return [{ columnId: step.config.column_id, kind: "set_cell" }];
    if (step.kind === "ai_extract" && Array.isArray(step.config.fields))
      return step.config.fields.flatMap((id) =>
        typeof id === "string" ? [{ columnId: id, kind: "ai_extract" }] : [],
      );
    return [];
  });
}

export function flowKinds(config: Json) {
  return new Set(parseFlow(config).steps.map((step) => step.kind));
}

export type FlowStepResult = {
  node_id: string;
  kind: StepKind;
  ok: boolean;
  summary: string;
  branch?: "yes" | "no";
};

export function flowResult(result: Json | null): {
  steps: FlowStepResult[];
  failedNode: string | null;
} {
  if (!isRecord(result) || result.flow !== true)
    return { steps: [], failedNode: null };
  const steps = Array.isArray(result.steps)
    ? result.steps.flatMap((raw): FlowStepResult[] =>
        isRecord(raw) &&
        typeof raw.node_id === "string" &&
        isKind(raw.kind) &&
        typeof raw.summary === "string"
          ? [
              {
                node_id: raw.node_id,
                kind: raw.kind,
                ok: raw.ok === true,
                summary: raw.summary,
                ...(raw.branch === "yes" || raw.branch === "no"
                  ? { branch: raw.branch }
                  : {}),
              },
            ]
          : [],
      )
    : [];
  return {
    steps,
    failedNode:
      typeof result.failed_node === "string" ? result.failed_node : null,
  };
}

const londonDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayPlus(offsetDays: number, now = new Date()) {
  const today = londonDate.format(now);
  const base = new Date(`${today}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

export type ConditionOp =
  | "is"
  | "is_not"
  | "contains"
  | "not_contains"
  | "equals"
  | "greater"
  | "less"
  | "before"
  | "after"
  | "empty"
  | "not_empty"
  | "checked"
  | "unchecked";

export type DateMode = "date" | "today";

export type ConditionConfig = {
  columnId: string | null;
  op: ConditionOp;
  value: Json;
  dateMode: DateMode;
  offsetDays: number;
};

const OPS: Record<ConditionOp, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  not_contains: "doesn't contain",
  equals: "equals",
  greater: "is more than",
  less: "is less than",
  before: "is before",
  after: "is after",
  empty: "is empty",
  not_empty: "has a value",
  checked: "is ticked",
  unchecked: "isn't ticked",
};

export const opLabel = (op: ConditionOp) => OPS[op];

export function conditionOps(type: string | null): ConditionOp[] {
  switch (type) {
    case "status":
    case "recruitment":
      return ["is", "is_not", "empty", "not_empty"];
    case "number":
      return ["equals", "greater", "less", "empty", "not_empty"];
    case "date":
      return ["before", "after", "empty", "not_empty"];
    case "checkbox":
      return ["checked", "unchecked"];
    case "file":
      return ["not_empty", "empty"];
    case null:
      return ["contains", "not_contains", "is"];
    default:
      return ["contains", "not_contains", "is", "is_not", "empty", "not_empty"];
  }
}

export const opNeedsValue = (op: ConditionOp) =>
  op !== "empty" &&
  op !== "not_empty" &&
  op !== "checked" &&
  op !== "unchecked";

export function conditionConfig(config: Record<string, Json>): ConditionConfig {
  const op =
    typeof config.op === "string" && config.op in OPS ? config.op : "is";
  return {
    columnId: typeof config.column_id === "string" ? config.column_id : null,
    op: op as ConditionOp,
    value: config.value ?? null,
    dateMode: config.date_mode === "today" ? "today" : "date",
    offsetDays:
      typeof config.offset_days === "number" &&
      Number.isFinite(config.offset_days)
        ? Math.trunc(config.offset_days)
        : 0,
  };
}

const isEmpty = (value: Json) =>
  value === null ||
  value === false ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

const fold = (value: string) => value.trim().toLocaleLowerCase("en-GB");

export function evaluateCondition(
  condition: ConditionConfig,
  item: { name: string; custom: Json },
  columns: BoardColumn[],
): boolean | null {
  const column =
    condition.columnId === ITEM_NAME
      ? null
      : (columns.find((entry) => entry.id === condition.columnId) ?? null);
  if (condition.columnId !== ITEM_NAME && !column) return null;
  const raw: Json = column ? customValue(item, column.id) : item.name;
  const { op, value } = condition;

  if (op === "empty") return isEmpty(raw);
  if (op === "not_empty") return !isEmpty(raw);
  if (op === "checked") return raw === true;
  if (op === "unchecked") return raw !== true;

  if (column?.type === "number") {
    const left = asNumber(raw);
    const right = asNumber(value);
    if (left === null || right === null) return false;
    if (op === "greater") return left > right;
    if (op === "less") return left < right;
    return left === right;
  }

  if (column?.type === "date") {
    const left = asDate(raw);
    const right =
      condition.dateMode === "today"
        ? todayPlus(condition.offsetDays)
        : asDate(value);
    if (!left || !right) return false;
    return op === "before" ? left < right : left > right;
  }

  if (column?.type === "status" || column?.type === "recruitment") {
    const same = asText(raw) === asText(value);
    return op === "is_not" ? !same : same;
  }

  const left = fold(asText(raw) ?? "");
  const right = fold(asText(value) ?? "");
  switch (op) {
    case "contains":
      return right !== "" && left.includes(right);
    case "not_contains":
      return right === "" || !left.includes(right);
    case "is_not":
      return left !== right;
    default:
      return left === right;
  }
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function describeCondition(
  config: Record<string, Json>,
  columns: BoardColumn[],
) {
  const condition = conditionConfig(config);
  const column = columns.find((entry) => entry.id === condition.columnId);
  const subject =
    condition.columnId === ITEM_NAME
      ? "Item name"
      : (column?.label ?? (condition.columnId ? "A deleted column" : null));
  if (!subject) return "Pick a column to check";
  const verb = opLabel(condition.op);
  if (!opNeedsValue(condition.op)) return `${subject} ${verb}`;
  let shown = asText(condition.value) ?? "";
  if (column?.type === "status" || column?.type === "recruitment")
    shown =
      columnOptions(column).find((option) => option.value === shown)?.label ??
      shown;
  if (column?.type === "date") {
    if (condition.dateMode === "today") {
      const days = condition.offsetDays;
      shown = !days
        ? "today"
        : `today ${days > 0 ? "+" : "−"} ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"}`;
    } else {
      const date = asDate(condition.value);
      shown = date ? dateFormat.format(new Date(`${date}T00:00:00Z`)) : "";
    }
  }
  return shown ? `${subject} ${verb} “${shown}”` : `${subject} ${verb} …`;
}
