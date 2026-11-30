import {
  canExtractInto,
  canSet,
  describeAction,
  describeRecipient,
  describeSetCell,
  describeTrigger,
  extractConfig,
  isAction,
  isTrigger,
  messageConfig,
  setCellConfig,
  statusTriggerValue,
  AUTOMATION_NAME_MAX,
  type Automation,
  type AutomationSpec,
  type AutomationTrigger,
} from "@/lib/automations";
import { columnOptions, type BoardColumn } from "@/lib/columns";
import {
  conditionConfig,
  conditionOps,
  describeCondition,
  evaluateCondition,
  FLOW_ACTION,
  FLOW_MAX_EDGES,
  FLOW_MAX_STEPS,
  isFlow,
  ITEM_NAME,
  opNeedsValue,
  parseFlow,
  reachableSteps,
  serialiseFlow,
  TRIGGER_NODE,
  type Flow,
  type FlowEdge,
  type FlowHandle,
  type FlowStep,
  type Point,
  type StepKind,
} from "@/lib/flow-graph";
import type { Json } from "@/lib/supabase/database.types";

export type Service = "resend" | "twilio" | "claude";
export type StepGroup = "Logic" | "Board" | "Messages";
export type Tone = "purple" | "amber" | "blue" | "teal" | "green" | "orange";

export type StepMeta = {
  title: string;
  blurb: string;
  group: StepGroup;
  service: Service | null;
  tone: Tone;
};

export const STEP_META: Record<StepKind, StepMeta> = {
  condition: {
    title: "If / else",
    blurb: "Check a column and branch into Yes and No paths.",
    group: "Logic",
    service: null,
    tone: "amber",
  },
  set_cell: {
    title: "Set a cell",
    blurb: "Change a column on the item: a label, a value, a date or a tick.",
    group: "Board",
    service: null,
    tone: "blue",
  },
  ai_extract: {
    title: "Extract with AI",
    blurb: "Read the uploaded file and fill columns from it.",
    group: "Board",
    service: "claude",
    tone: "teal",
  },
  send_email: {
    title: "Send an email",
    blurb: "Email the item's contact or a fixed address.",
    group: "Messages",
    service: "resend",
    tone: "green",
  },
  send_sms: {
    title: "Send a text",
    blurb: "Text the item's phone number or a fixed number.",
    group: "Messages",
    service: "twilio",
    tone: "orange",
  },
};

export const SERVICE_META: Record<
  Service,
  { name: string; does: string; setup: string }
> = {
  resend: {
    name: "Resend",
    does: "Emails",
    setup: "Add RESEND_API_KEY and RESEND_FROM on the server.",
  },
  twilio: {
    name: "Twilio",
    does: "Text messages",
    setup:
      "Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM on the server.",
  },
  claude: {
    name: "Claude",
    does: "AI extraction",
    setup: "Add ANTHROPIC_API_KEY on the server.",
  },
};

export const TRIGGER_TONE: Tone = "purple";

export type TriggerSpec = {
  trigger: AutomationTrigger;
  columnId: string | null;
  status: string | null;
};

export const newStepId = () => crypto.randomUUID().slice(0, 8);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_TYPES = new Set(["text", "email", "phone", "link"]);

export function triggerSpec(
  automation: Pick<
    Automation,
    "trigger" | "trigger_column_id" | "config"
  > | null,
  columns: BoardColumn[],
): TriggerSpec {
  if (automation && isTrigger(automation.trigger))
    return {
      trigger: automation.trigger,
      columnId: automation.trigger_column_id,
      status: statusTriggerValue(automation),
    };
  const status = columns.find((column) => column.type === "status");
  return status
    ? { trigger: "status_is", columnId: status.id, status: null }
    : { trigger: "item_created", columnId: null, status: null };
}

export function triggerColumns(
  trigger: AutomationTrigger,
  columns: BoardColumn[],
) {
  if (trigger === "file_added")
    return columns.filter((column) => column.type === "file");
  if (trigger === "status_is")
    return columns.filter((column) => column.type === "status");
  return [];
}

export function triggerIssue(spec: TriggerSpec, columns: BoardColumn[]) {
  if (spec.trigger === "item_created") return null;
  const column = triggerColumns(spec.trigger, columns).find(
    (entry) => entry.id === spec.columnId,
  );
  if (!column)
    return spec.trigger === "file_added"
      ? "Pick the Files column to watch."
      : "Pick the Status column to watch.";
  if (
    spec.status &&
    !columnOptions(column).some((option) => option.value === spec.status)
  )
    return "That label no longer exists.";
  return null;
}

const triggerAsSpec = (spec: TriggerSpec): AutomationSpec => ({
  trigger: spec.trigger,
  trigger_column_id: spec.trigger === "item_created" ? null : spec.columnId,
  action: FLOW_ACTION,
  config: spec.status ? { status: spec.status } : {},
});

export const describeFlowTrigger = (
  spec: TriggerSpec,
  columns: BoardColumn[],
) => describeTrigger(triggerAsSpec(spec), columns);

export function defaultStepConfig(
  kind: StepKind,
  columns: BoardColumn[],
  trigger: TriggerSpec,
  columnId?: string,
): Record<string, Json> {
  const usable = columns.filter((column) => column.id !== trigger.columnId);
  switch (kind) {
    case "condition": {
      const column =
        columns.find((entry) => entry.id === columnId) ??
        usable.find((entry) => entry.type === "status") ??
        usable[0];
      const op = conditionOps(column?.type ?? null)[0];
      return { column_id: column?.id ?? ITEM_NAME, op, value: null };
    }
    case "set_cell": {
      const column =
        usable.find((entry) => entry.id === columnId && canSet(entry)) ??
        usable.find((entry) => entry.type === "status") ??
        usable.find(canSet);
      return {
        column_id: column?.id ?? "",
        mode: "value",
        value: column?.type === "checkbox" ? true : null,
      };
    }
    case "ai_extract":
      return { fields: [], overwrite: false };
    case "send_email": {
      const column = columns.find((entry) => entry.type === "email");
      return {
        to: column
          ? { kind: "column", column_id: column.id }
          : { kind: "fixed", value: "" },
        subject: "",
        body: "",
      };
    }
    case "send_sms": {
      const column = columns.find((entry) => entry.type === "phone");
      return {
        to: column
          ? { kind: "column", column_id: column.id }
          : { kind: "fixed", value: "" },
        body: "",
      };
    }
  }
}

export function describeStep(step: FlowStep, columns: BoardColumn[]) {
  const settings = { config: step.config };
  switch (step.kind) {
    case "condition":
      return describeCondition(step.config, columns);
    case "set_cell": {
      const text = describeSetCell(
        {
          trigger: "item_created",
          trigger_column_id: null,
          action: "set_cell",
          config: step.config,
        },
        columns,
      );
      return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
    }
    case "ai_extract": {
      const { fields } = extractConfig(settings);
      const labels = fields
        .map((id) => columns.find((column) => column.id === id)?.label)
        .filter((label): label is string => Boolean(label));
      return labels.length
        ? `Fill ${labels.join(", ")}`
        : "Pick columns to fill";
    }
    case "send_email": {
      const { to, subject } = messageConfig(settings);
      const who = describeRecipient(to, columns);
      return subject.trim() ? `To ${who}: “${subject.trim()}”` : `To ${who}`;
    }
    case "send_sms":
      return `To ${describeRecipient(messageConfig(settings).to, columns)}`;
  }
}

export function stepIssue(
  step: FlowStep,
  columns: BoardColumn[],
  trigger: TriggerSpec,
): string | null {
  const settings = { config: step.config };
  switch (step.kind) {
    case "condition": {
      const condition = conditionConfig(step.config);
      const column =
        condition.columnId === ITEM_NAME
          ? null
          : columns.find((entry) => entry.id === condition.columnId);
      if (condition.columnId !== ITEM_NAME && !column)
        return "Pick a column to check.";
      if (!conditionOps(column?.type ?? null).includes(condition.op))
        return "Pick how to compare it.";
      if (!opNeedsValue(condition.op)) return null;
      const value = condition.value;
      if (column?.type === "status" || column?.type === "recruitment")
        return columnOptions(column).some((option) => option.value === value)
          ? null
          : "Pick the label to compare with.";
      if (column?.type === "number")
        return typeof value === "number" ? null : "Enter a number.";
      if (column?.type === "date")
        return condition.dateMode === "today" ||
          (typeof value === "string" && DATE_PATTERN.test(value))
          ? null
          : "Pick a date.";
      return typeof value === "string" && value.trim()
        ? null
        : "Enter the text to compare with.";
    }
    case "set_cell": {
      const { columnId, mode, value } = setCellConfig(settings);
      const column = columns.find((entry) => entry.id === columnId);
      if (!column || !canSet(column)) return "Pick a column to set.";
      if (column.id === trigger.columnId)
        return "It can't set the column that starts the flow.";
      if (mode === "today")
        return column.type === "date"
          ? null
          : "Only a date can be set to today.";
      if (mode === "clear" || column.type === "checkbox") return null;
      if (column.type === "status")
        return columnOptions(column).some((option) => option.value === value)
          ? null
          : "Pick the label to set.";
      if (column.type === "number")
        return typeof value === "number" ? null : "Enter a number.";
      if (column.type === "date")
        return typeof value === "string" && DATE_PATTERN.test(value)
          ? null
          : "Pick a date.";
      if (TEXT_TYPES.has(column.type))
        return typeof value === "string" && value.trim()
          ? null
          : "Enter the value to set.";
      return null;
    }
    case "ai_extract": {
      if (trigger.trigger !== "file_added")
        return "AI extraction needs the flow to start when a file is added.";
      const { fields } = extractConfig(settings);
      const valid = fields.filter((id) =>
        columns.some(
          (column) =>
            column.id === id &&
            canExtractInto(column) &&
            column.id !== trigger.columnId,
        ),
      );
      return valid.length ? null : "Tick at least one column to fill.";
    }
    case "send_email":
    case "send_sms": {
      const email = step.kind === "send_email";
      const { to, subject, body } = messageConfig(settings);
      if (!to) return "Pick who to send to.";
      if (to.kind === "column") {
        const column = columns.find((entry) => entry.id === to.columnId);
        if (!column || column.type !== (email ? "email" : "phone"))
          return email ? "Pick an Email column." : "Pick a Phone column.";
      } else {
        const valid = email
          ? EMAIL_PATTERN.test(to.value.trim())
          : to.value.replace(/\D/g, "").length >= 7;
        if (!valid)
          return email
            ? "Enter a valid email address."
            : "Enter a valid phone number.";
      }
      if (email && !subject.trim()) return "Give the email a subject.";
      if (!body.trim()) return "Write the message.";
      return null;
    }
  }
}

export type FlowIssues = {
  trigger: string | null;
  steps: Map<string, string>;
  unconnected: Set<string>;
  general: string | null;
  count: number;
};

export function flowIssues(
  flow: Flow,
  trigger: TriggerSpec,
  columns: BoardColumn[],
): FlowIssues {
  const steps = new Map<string, string>();
  for (const step of flow.steps) {
    const issue = stepIssue(step, columns, trigger);
    if (issue) steps.set(step.id, issue);
  }
  const reachable = reachableSteps(flow);
  const unconnected = new Set(
    flow.steps.filter((step) => !reachable.has(step.id)).map((step) => step.id),
  );
  const triggerProblem = triggerIssue(trigger, columns);
  let general: string | null = null;
  if (
    !flow.steps.some(
      (step) => reachable.has(step.id) && step.kind !== "condition",
    )
  )
    general = "Connect at least one action to the trigger.";
  if (flow.steps.length > FLOW_MAX_STEPS)
    general = `A flow can have up to ${FLOW_MAX_STEPS} steps.`;
  if (flow.edges.length > FLOW_MAX_EDGES)
    general = `A flow can have up to ${FLOW_MAX_EDGES} connections.`;
  return {
    trigger: triggerProblem,
    steps,
    unconnected,
    general,
    count: steps.size + (triggerProblem ? 1 : 0) + (general ? 1 : 0),
  };
}

const GAP_Y = 190;
const GAP_X = 330;

export function flowFromAutomation(automation: Automation): Flow {
  if (isFlow(automation)) return parseFlow(automation.config);
  if (!isAction(automation.action) || automation.action === "flow")
    return { trigger: { x: 0, y: 0 }, steps: [], edges: [] };
  const raw =
    automation.config &&
    typeof automation.config === "object" &&
    !Array.isArray(automation.config)
      ? automation.config
      : {};
  const config: Record<string, Json> = {};
  for (const [key, value] of Object.entries(raw))
    if (key !== "status" && value !== undefined) config[key] = value;
  const id = newStepId();
  return {
    trigger: { x: 0, y: 0 },
    steps: [{ id, kind: automation.action, x: 0, y: GAP_Y, config }],
    edges: [{ id: newStepId(), from: TRIGGER_NODE, handle: "next", to: id }],
  };
}

export const emptyFlow = (): Flow => ({
  trigger: { x: 0, y: 0 },
  steps: [],
  edges: [],
});

export function placeAfter(
  flow: Flow,
  from: string,
  handle: FlowHandle,
): { x: number; y: number } {
  const parent =
    from === TRIGGER_NODE
      ? flow.trigger
      : (flow.steps.find((step) => step.id === from) ?? flow.trigger);
  const shift = handle === "yes" ? -GAP_X / 2 : handle === "no" ? GAP_X / 2 : 0;
  const siblings = flow.edges.filter(
    (edge) => edge.from === from && edge.handle === handle,
  ).length;
  return { x: parent.x + shift + siblings * GAP_X, y: parent.y + GAP_Y };
}

export type DraftFlow = Pick<
  Automation,
  "name" | "trigger" | "trigger_column_id" | "action" | "config"
>;

export function flowDraft(
  name: string,
  trigger: TriggerSpec,
  flow: Flow,
  columns: BoardColumn[],
): DraftFlow {
  const spec: AutomationSpec = {
    ...triggerAsSpec(trigger),
    config: {
      ...(trigger.trigger === "status_is" && trigger.status
        ? { status: trigger.status }
        : {}),
      flow: serialiseFlow(flow),
    },
  };
  return {
    ...spec,
    name: (name.trim() || defaultFlowName(trigger, flow, columns)).slice(
      0,
      AUTOMATION_NAME_MAX,
    ),
  };
}

export function defaultFlowName(
  trigger: TriggerSpec,
  flow: Flow,
  columns: BoardColumn[],
) {
  const spec: AutomationSpec = {
    ...triggerAsSpec(trigger),
    config: { flow: serialiseFlow(flow) },
  };
  const action = describeAction(spec, columns);
  const when = describeFlowTrigger(trigger, columns);
  const name = `${action.charAt(0).toUpperCase()}${action.slice(1)} ${when.charAt(0).toLowerCase()}${when.slice(1)}`;
  return name.length > AUTOMATION_NAME_MAX
    ? `${name.slice(0, AUTOMATION_NAME_MAX - 1)}…`
    : name;
}

export type FlowTemplate = {
  id: string;
  title: string;
  blurb: string;
  kinds: StepKind[];
  build: (columns: BoardColumn[]) => { trigger: TriggerSpec; flow: Flow };
};

function chain(
  trigger: TriggerSpec,
  columns: BoardColumn[],
  parts: {
    kind: StepKind;
    config?: Record<string, Json>;
    from?: number;
    handle?: FlowHandle;
  }[],
): { trigger: TriggerSpec; flow: Flow } {
  const flow = emptyFlow();
  const ids: string[] = [];
  parts.forEach((part, index) => {
    const from =
      part.from === undefined
        ? index === 0
          ? TRIGGER_NODE
          : ids[index - 1]
        : part.from < 0
          ? TRIGGER_NODE
          : ids[part.from];
    const handle = part.handle ?? "next";
    const position = placeAfter(flow, from, handle);
    const id = newStepId();
    ids.push(id);
    flow.steps.push({
      id,
      kind: part.kind,
      ...position,
      config: {
        ...defaultStepConfig(part.kind, columns, trigger),
        ...part.config,
      },
    });
    const edge: FlowEdge = { id: newStepId(), from, handle, to: id };
    flow.edges.push(edge);
  });
  return { trigger, flow };
}

export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "welcome",
    title: "Welcome new items",
    blurb: "When an item is added, email them and mark it as contacted.",
    kinds: ["send_email", "set_cell"],
    build: (columns) =>
      chain(
        { trigger: "item_created", columnId: null, status: null },
        columns,
        [
          {
            kind: "send_email",
            config: {
              subject: "Thanks for getting in touch, {{Item}}",
              body: "Hi {{Item}},\n\nThanks for getting in touch. We'll be in contact shortly.\n\nThe {{Board}} team",
            },
          },
          { kind: "set_cell" },
        ],
      ),
  },
  {
    id: "status-follow-up",
    title: "Follow up on a status",
    blurb:
      "When a status changes, text them if there's a phone number, otherwise email.",
    kinds: ["condition", "send_sms", "send_email"],
    build: (columns) => {
      const status = columns.find((column) => column.type === "status");
      const phone = columns.find((column) => column.type === "phone");
      const trigger: TriggerSpec = status
        ? { trigger: "status_is", columnId: status.id, status: null }
        : { trigger: "item_created", columnId: null, status: null };
      return chain(trigger, columns, [
        {
          kind: "condition",
          config: phone
            ? { column_id: phone.id, op: "not_empty", value: null }
            : {},
        },
        {
          kind: "send_sms",
          from: 0,
          handle: "yes",
          config: { body: "Hi {{Item}}, a quick update from {{Board}}." },
        },
        {
          kind: "send_email",
          from: 0,
          handle: "no",
          config: {
            subject: "An update from {{Board}}",
            body: "Hi {{Item}},\n\nA quick update on your enquiry.\n\nThe {{Board}} team",
          },
        },
      ]);
    },
  },
  {
    id: "cv-intake",
    title: "Read CVs with AI",
    blurb:
      "When a file is added, fill columns from it, then email the candidate.",
    kinds: ["ai_extract", "send_email"],
    build: (columns) => {
      const files = columns.find((column) => column.type === "file");
      const trigger: TriggerSpec = files
        ? { trigger: "file_added", columnId: files.id, status: null }
        : { trigger: "item_created", columnId: null, status: null };
      const fields = columns
        .filter((column) => canExtractInto(column) && column.id !== files?.id)
        .map((column) => column.id);
      return chain(trigger, columns, [
        { kind: "ai_extract", config: { fields, overwrite: false } },
        {
          kind: "send_email",
          config: {
            subject: "We've received your CV",
            body: "Hi {{Item}},\n\nThanks for sending your CV. We'll be in touch soon.\n\nThe {{Board}} team",
          },
        },
      ]);
    },
  },
];

const handlesFor = (kind: StepKind | "trigger"): FlowHandle[] =>
  kind === "condition" ? ["yes", "no"] : ["next"];

export function tidyFlow(flow: Flow): Flow {
  const kindOf = (id: string) =>
    id === TRIGGER_NODE
      ? "trigger"
      : (flow.steps.find((step) => step.id === id)?.kind ?? "set_cell");
  const placed = new Set<string>([TRIGGER_NODE]);
  const tree = new Map<string, string[]>();
  const order = [TRIGGER_NODE];
  while (order.length) {
    const id = order.shift() as string;
    const children: string[] = [];
    for (const handle of handlesFor(kindOf(id)))
      for (const child of childrenOfId(flow, id, handle)) {
        if (placed.has(child)) continue;
        placed.add(child);
        children.push(child);
        order.push(child);
      }
    tree.set(id, children);
  }
  const width = new Map<string, number>();
  const measure = (id: string): number => {
    const children = tree.get(id) ?? [];
    const total = children.reduce((sum, child) => sum + measure(child), 0);
    const value = Math.max(1, total);
    width.set(id, value);
    return value;
  };
  measure(TRIGGER_NODE);
  const spot = new Map<string, Point>();
  const place = (id: string, left: number, depth: number) => {
    const span = width.get(id) ?? 1;
    spot.set(id, { x: (left + span / 2 - 0.5) * GAP_X, y: depth * GAP_Y });
    let cursor = left;
    for (const child of tree.get(id) ?? []) {
      place(child, cursor, depth + 1);
      cursor += width.get(child) ?? 1;
    }
  };
  place(TRIGGER_NODE, 0, 0);
  const origin = spot.get(TRIGGER_NODE) ?? { x: 0, y: 0 };
  const deepest = Math.max(0, ...[...spot.values()].map((point) => point.y));
  let loose = 0;
  return {
    ...flow,
    trigger: { x: 0, y: 0 },
    steps: flow.steps.map((step) => {
      const point = spot.get(step.id);
      if (point)
        return { ...step, x: point.x - origin.x, y: point.y - origin.y };
      const x = loose * GAP_X;
      loose += 1;
      return { ...step, x, y: deepest + GAP_Y * 1.5 };
    }),
  };
}

function childrenOfId(flow: Flow, from: string, handle: FlowHandle) {
  return flow.edges
    .filter((edge) => edge.from === from && edge.handle === handle)
    .map((edge) => edge.to)
    .filter((id) => flow.steps.some((step) => step.id === id))
    .sort((a, b) => {
      const left = flow.steps.find((step) => step.id === a);
      const right = flow.steps.find((step) => step.id === b);
      return (left?.x ?? 0) - (right?.x ?? 0);
    });
}

export type PreviewPath = {
  nodes: Set<string>;
  edges: Set<string>;
  branches: Map<string, "yes" | "no">;
};

export function previewPath(
  flow: Flow,
  item: { name: string; custom: Json },
  columns: BoardColumn[],
): PreviewPath {
  const nodes = new Set<string>([TRIGGER_NODE]);
  const edges = new Set<string>();
  const branches = new Map<string, "yes" | "no">();
  const walk = (from: string, handle: FlowHandle) => {
    for (const edge of flow.edges) {
      if (edge.from !== from || edge.handle !== handle || nodes.has(edge.to))
        continue;
      const step = flow.steps.find((entry) => entry.id === edge.to);
      if (!step) continue;
      edges.add(edge.id);
      nodes.add(step.id);
      if (step.kind === "condition") {
        const passed = evaluateCondition(
          conditionConfig(step.config),
          item,
          columns,
        );
        const branch = passed ? "yes" : "no";
        branches.set(step.id, branch);
        walk(step.id, branch);
      } else walk(step.id, "next");
    }
  };
  walk(TRIGGER_NODE, "next");
  return { nodes, edges, branches };
}
