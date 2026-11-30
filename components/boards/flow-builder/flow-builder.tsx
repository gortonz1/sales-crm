"use client";

import "@xyflow/react/dist/base.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type OnConnectEnd,
} from "@xyflow/react";
import {
  automationsReady,
  type Readiness,
} from "@/app/(app)/boards/automation-actions";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import { useMobileBreakpoints } from "@/hooks/use-mobile-breakpoints";
import { Input } from "@/components/_ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/_ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  AUTOMATION_NAME_MAX,
  jobAgo,
  jobStatus,
  summariseOutcome,
  type Automation,
} from "@/lib/automations";
import type { BoardColumn } from "@/lib/columns";
import {
  conditionOps,
  flowResult,
  FLOW_MAX_STEPS,
  serialiseFlow,
  TRIGGER_NODE,
  wouldLoop,
  type Flow,
  type FlowHandle,
  type Point,
  type StepKind,
} from "@/lib/flow-graph";
import {
  defaultFlowName,
  defaultStepConfig,
  emptyFlow,
  flowDraft,
  flowFromAutomation,
  flowIssues,
  FLOW_TEMPLATES,
  newStepId,
  placeAfter,
  previewPath,
  STEP_META,
  tidyFlow,
  triggerSpec,
  type TriggerSpec,
} from "@/lib/flows";
import type { Json } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import ArrowLeftIcon from "@/public/assets/images/automations/arrow-left.svg";
import FitIcon from "@/public/assets/images/automations/fit.svg";
import ZoomInIcon from "@/public/assets/images/automations/zoom-in.svg";
import ZoomOutIcon from "@/public/assets/images/automations/zoom-out.svg";
import PlusIcon from "@/public/assets/images/_common/plus.svg";
import type { AutomationsApi } from "../use-automations";
import { edgeTypes } from "./flow-edge";
import {
  NODE_WIDTH,
  nodeTypes,
  type CanvasEdge,
  type CanvasNode,
} from "./flow-nodes";
import { FlowUiContext, StepTile, type FlowUi, type NodeRuns } from "./flow-ui";
import { StepInspector, TriggerInspector } from "./step-inspector";
import StepMenu from "./step-menu";
import StepPalette, { DRAG_TYPE } from "./step-palette";

export type BuilderItem = { id: string; name: string; custom: Json };

type Config = Record<string, Json>;
type QuickAdd = { from: string; handle: FlowHandle; x: number; y: number };
type Anchor = { from: string; handle: FlowHandle } | { position: Point };

const NO_PREVIEW = "__none__";
const PREVIEW_LIMIT = 300;

function toNodes(flow: Flow): CanvasNode[] {
  return [
    {
      id: TRIGGER_NODE,
      type: "trigger",
      position: { x: flow.trigger.x, y: flow.trigger.y },
      data: {},
      deletable: false,
    },
    ...flow.steps.map(
      (step): CanvasNode => ({
        id: step.id,
        type: "step",
        position: { x: step.x, y: step.y },
        data: { kind: step.kind, config: step.config },
      }),
    ),
  ];
}

const edgeFor = (from: string, handle: FlowHandle, to: string): CanvasEdge => ({
  id: newStepId(),
  source: from,
  sourceHandle: handle,
  target: to,
  type: "flow",
  data: { handle },
});

const toEdges = (flow: Flow): CanvasEdge[] =>
  flow.edges.map((edge) => ({
    ...edgeFor(edge.from, edge.handle, edge.to),
    id: edge.id,
  }));

const asHandle = (value: string | null | undefined): FlowHandle =>
  value === "yes" || value === "no" ? value : "next";

function fromCanvas(nodes: CanvasNode[], edges: CanvasEdge[]): Flow {
  const trigger = nodes.find((node) => node.id === TRIGGER_NODE)?.position ?? {
    x: 0,
    y: 0,
  };
  return {
    trigger: { x: trigger.x, y: trigger.y },
    steps: nodes.flatMap((node) =>
      node.type === "step"
        ? [
            {
              id: node.id,
              kind: node.data.kind,
              x: node.position.x,
              y: node.position.y,
              config: node.data.config,
            },
          ]
        : [],
    ),
    edges: edges.map((edge) => ({
      id: edge.id,
      from: edge.source,
      handle: asHandle(edge.sourceHandle),
      to: edge.target,
    })),
  };
}

const snapshotOf = (
  name: string,
  enabled: boolean,
  trigger: TriggerSpec,
  flow: Flow,
) =>
  JSON.stringify({
    name: name.trim(),
    enabled,
    trigger,
    flow: serialiseFlow(flow),
  });

export default function FlowBuilder(props: {
  automation: Automation | null;
  onClose: () => void;
  api: AutomationsApi;
  columns: BoardColumn[];
  boardName: string;
  items: BuilderItem[];
}) {
  return (
    <ReactFlowProvider>
      <Builder {...props} />
    </ReactFlowProvider>
  );
}

function CanvasButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="rounded-lg"
    >
      {children}
    </Button>
  );
}

function Builder({
  automation,
  onClose,
  api,
  columns,
  boardName,
  items,
}: {
  automation: Automation | null;
  onClose: () => void;
  api: AutomationsApi;
  columns: BoardColumn[];
  boardName: string;
  items: BuilderItem[];
}) {
  const flowApi = useReactFlow<CanvasNode, CanvasEdge>();
  const [initial] = useState(() => {
    const trigger = triggerSpec(automation, columns);
    const flow = automation ? flowFromAutomation(automation) : emptyFlow();
    const name = automation?.name ?? "";
    const enabled = automation?.enabled ?? true;
    return {
      trigger,
      flow,
      name,
      enabled,
      snapshot:
        automation?.action === "flow"
          ? snapshotOf(name, enabled, trigger, flow)
          : "",
    };
  });
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(
    toNodes(initial.flow),
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<CanvasEdge>(
    toEdges(initial.flow),
  );
  const [trigger, setTrigger] = useState<TriggerSpec>(initial.trigger);
  const [name, setName] = useState(initial.name);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [savedId, setSavedId] = useState<string | null>(automation?.id ?? null);
  const [baseline, setBaseline] = useState(initial.snapshot);
  const [saving, setSaving] = useState(false);
  const [strict, setStrict] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [ready, setReady] = useState<Readiness | null>(null);
  const [quickAdd, setQuickAdd] = useState<QuickAdd | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const { belowLg } = useMobileBreakpoints();

  useEffect(() => {
    let cancelled = false;
    automationsReady().then((result) => {
      if (!cancelled) setReady(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const flow = useMemo(() => fromCanvas(nodes, edges), [nodes, edges]);
  const issues = useMemo(
    () => flowIssues(flow, trigger, columns),
    [flow, trigger, columns],
  );
  const snapshot = snapshotOf(name, enabled, trigger, flow);
  const dirty = snapshot !== baseline;
  const selected = nodes.find((node) => node.selected) ?? null;
  const placeholder = defaultFlowName(trigger, flow, columns);

  const used = useMemo(() => {
    const map = new Map<string, Set<FlowHandle>>();
    for (const edge of edges) {
      const set = map.get(edge.source) ?? new Set<FlowHandle>();
      set.add(asHandle(edge.sourceHandle));
      map.set(edge.source, set);
    }
    return map;
  }, [edges]);

  const jobs = useMemo(
    () =>
      savedId ? api.jobs.filter((job) => job.automation_id === savedId) : [],
    [api.jobs, savedId],
  );
  const runs = useMemo(() => {
    const map = new Map<string, NodeRuns>();
    const bump = (id: string, ok: boolean) => {
      const entry = map.get(id) ?? { ok: 0, failed: 0 };
      if (ok) entry.ok += 1;
      else entry.failed += 1;
      map.set(id, entry);
    };
    for (const job of jobs) {
      const status = jobStatus(job);
      if (status === "done" || status === "failed")
        bump(TRIGGER_NODE, status === "done");
      for (const step of flowResult(job.result).steps)
        bump(step.node_id, step.ok);
    }
    return map;
  }, [jobs]);

  const previewItem = previewId
    ? (items.find((item) => item.id === previewId) ?? null)
    : null;
  const preview = useMemo(
    () => (previewItem ? previewPath(flow, previewItem, columns) : null),
    [flow, previewItem, columns],
  );

  const canAdd = useCallback(
    (kind: StepKind) =>
      kind !== "ai_extract" || trigger.trigger === "file_added",
    [trigger.trigger],
  );

  const reveal = useCallback(
    (position: Point) => {
      void flowApi.setCenter(position.x + NODE_WIDTH / 2, position.y + 70, {
        zoom: flowApi.getZoom(),
        duration: 350,
      });
    },
    [flowApi],
  );

  const addStep = useCallback(
    (kind: StepKind, anchor: Anchor, extra?: Config) => {
      if (flow.steps.length >= FLOW_MAX_STEPS) {
        setNotice({
          tone: "error",
          text: `A flow can have up to ${FLOW_MAX_STEPS} steps.`,
        });
        return;
      }
      if (!canAdd(kind)) return;
      const id = newStepId();
      const position =
        "from" in anchor
          ? placeAfter(flow, anchor.from, anchor.handle)
          : anchor.position;
      const config = { ...defaultStepConfig(kind, columns, trigger), ...extra };
      setNodes((current) => [
        ...current.map((node) =>
          node.selected ? { ...node, selected: false } : node,
        ),
        { id, type: "step", position, data: { kind, config }, selected: true },
      ]);
      if ("from" in anchor)
        setEdges((current) => [
          ...current.map((edge) =>
            edge.selected ? { ...edge, selected: false } : edge,
          ),
          edgeFor(anchor.from, anchor.handle, id),
        ]);
      reveal(position);
    },
    [flow, canAdd, columns, trigger, setNodes, setEdges, reveal],
  );

  const addAfter = useCallback(
    (from: string, handle: FlowHandle, kind: StepKind) =>
      addStep(kind, { from, handle }),
    [addStep],
  );

  function anchorForPalette(): Anchor {
    const pick = (id: string, kind: StepKind | "trigger"): Anchor => {
      if (kind !== "condition") return { from: id, handle: "next" };
      const taken = used.get(id);
      return {
        from: id,
        handle: taken?.has("yes") && !taken.has("no") ? "no" : "yes",
      };
    };
    if (selected)
      return pick(
        selected.id,
        selected.type === "step" ? selected.data.kind : "trigger",
      );
    const leaves = flow.steps
      .filter((step) => !issues.unconnected.has(step.id))
      .filter(
        (step) => step.kind !== "condition" && !used.get(step.id)?.has("next"),
      )
      .sort((a, b) => b.y - a.y);
    if (leaves[0]) return pick(leaves[0].id, leaves[0].kind);
    return { from: TRIGGER_NODE, handle: "next" };
  }

  function addFromPalette(kind: StepKind, extra?: Config) {
    addStep(kind, anchorForPalette(), extra);
  }

  function updateConfig(id: string, config: Config) {
    setNodes((current) =>
      current.map((node) =>
        node.id === id && node.type === "step"
          ? { ...node, data: { ...node.data, config } }
          : node,
      ),
    );
  }

  function changeTrigger(next: TriggerSpec) {
    setTrigger(next);
    if (next.columnId)
      setNodes((current) =>
        current.map((node) => {
          if (node.type !== "step" || node.data.kind !== "ai_extract")
            return node;
          const fields = Array.isArray(node.data.config.fields)
            ? node.data.config.fields
            : [];
          return {
            ...node,
            data: {
              ...node.data,
              config: {
                ...node.data.config,
                fields: fields.filter((id) => id !== next.columnId),
              },
            },
          };
        }),
      );
  }

  const isValidConnection = useCallback(
    (connection: Connection | CanvasEdge) => {
      if (
        connection.target === TRIGGER_NODE ||
        connection.source === connection.target
      )
        return false;
      const handle = asHandle(connection.sourceHandle);
      if (
        edges.some(
          (edge) =>
            edge.source === connection.source &&
            edge.target === connection.target &&
            asHandle(edge.sourceHandle) === handle,
        )
      )
        return false;
      return !wouldLoop(
        {
          edges: edges.map((edge) => ({
            id: edge.id,
            from: edge.source,
            to: edge.target,
            handle: asHandle(edge.sourceHandle),
          })),
        },
        connection.source,
        connection.target,
      );
    },
    [edges],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!isValidConnection(connection)) return;
      setEdges((current) => [
        ...current,
        edgeFor(
          connection.source,
          asHandle(connection.sourceHandle),
          connection.target,
        ),
      ]);
    },
    [isValidConnection, setEdges],
  );

  const onConnectEnd: OnConnectEnd = useCallback((event, state) => {
    if (state.isValid || !state.fromNode || state.fromHandle?.type !== "source")
      return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point) return;
    setQuickAdd({
      from: state.fromNode.id,
      handle: asHandle(state.fromHandle.id),
      x: point.clientX,
      y: point.clientY,
    });
  }, []);

  function onDrop(event: DragEvent) {
    const kind = event.dataTransfer.getData(DRAG_TYPE) as StepKind;
    if (!kind || !(kind in STEP_META)) return;
    event.preventDefault();
    const point = flowApi.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    addStep(kind, {
      position: { x: point.x - NODE_WIDTH / 2, y: point.y - 36 },
    });
  }

  function applyTemplate(id: string) {
    const template = FLOW_TEMPLATES.find((entry) => entry.id === id);
    if (!template) return;
    const built = template.build(columns);
    setTrigger(built.trigger);
    setNodes(toNodes(built.flow));
    setEdges(toEdges(built.flow));
    setTimeout(
      () => void flowApi.fitView({ padding: 0.3, maxZoom: 1, duration: 400 }),
      50,
    );
  }

  function tidy() {
    const next = tidyFlow(flow);
    const spots = new Map(
      next.steps.map((step) => [step.id, { x: step.x, y: step.y }]),
    );
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        position:
          node.id === TRIGGER_NODE
            ? next.trigger
            : (spots.get(node.id) ?? node.position),
      })),
    );
    setTimeout(
      () => void flowApi.fitView({ padding: 0.3, maxZoom: 1, duration: 400 }),
      50,
    );
  }

  async function save() {
    if (saving) return false;
    if (issues.count) {
      setStrict(true);
      const first = issues.trigger
        ? TRIGGER_NODE
        : (flow.steps.find((step) => issues.steps.has(step.id))?.id ?? null);
      if (first)
        setNodes((current) =>
          current.map((node) => ({ ...node, selected: node.id === first })),
        );
      setNotice({
        tone: "error",
        text:
          issues.general && issues.count === 1
            ? issues.general
            : `${issues.count} ${issues.count === 1 ? "thing needs" : "things need"} fixing before the flow can be saved.`,
      });
      return false;
    }
    setSaving(true);
    setNotice(null);
    const draft = flowDraft(name, trigger, flow, columns);
    let ok = false;
    if (savedId) ok = await api.update(savedId, { ...draft, enabled });
    else {
      const created = await api.add({ ...draft, enabled });
      if (created) {
        setSavedId(created.id);
        ok = true;
      }
    }
    setSaving(false);
    if (!ok) {
      setNotice({ tone: "error", text: "Couldn't save the flow." });
      return false;
    }
    setBaseline(snapshot);
    setStrict(false);
    setNotice({
      tone: "ok",
      text: enabled
        ? "Saved. The flow runs the next time its trigger happens."
        : "Saved. Turn it on when you're ready.",
    });
    return true;
  }

  function requestClose() {
    if (dirty) setConfirmClose(true);
    else onClose();
  }

  function onKeyDown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void save();
    }
  }

  const ui: FlowUi = {
    columns,
    trigger,
    issues,
    strict,
    ready,
    runs,
    preview,
    usedHandles: (id) => used.get(id) ?? new Set(),
    canAdd,
    addAfter,
  };

  const inspector =
    selected?.type === "trigger" ? (
      <TriggerInspector
        trigger={trigger}
        columns={columns}
        onChange={changeTrigger}
        issue={issues.trigger}
      />
    ) : selected?.type === "step" ? (
      <StepInspector
        key={selected.id}
        kind={selected.data.kind}
        config={selected.data.config}
        columns={columns}
        trigger={trigger}
        ready={ready}
        issue={issues.steps.get(selected.id) ?? null}
        onChange={(config) => updateConfig(selected.id, config)}
        onDelete={() =>
          void flowApi.deleteElements({ nodes: [{ id: selected.id }] })
        }
      />
    ) : null;

  const recent = jobs.slice(0, 6);
  const empty = flow.steps.length === 0;

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && requestClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="data-[state=open]:animate-in data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/60 duration-200" />
        <DialogPrimitive.Content
          onKeyDown={onKeyDown}
          onEscapeKeyDown={(event) => {
            if (quickAdd) {
              event.preventDefault();
              setQuickAdd(null);
            } else if (selected) {
              event.preventDefault();
              setNodes((current) =>
                current.map((node) => ({ ...node, selected: false })),
              );
            }
          }}
          className="bg-background text-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98] data-[state=open]:ease-power3-out fixed inset-0 z-50 flex flex-col duration-250 outline-none"
        >
          <DialogPrimitive.Description className="sr-only">
            Build an automation for {boardName} by connecting a trigger to
            steps.
          </DialogPrimitive.Description>
          <header className="border-line-strong flex shrink-0 flex-col border-b">
            <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={requestClose}
                aria-label="Back to the board"
              >
                <ArrowLeftIcon aria-hidden className="size-3.5" />
                <span className="hidden sm:inline">{boardName}</span>
              </Button>
              <span
                aria-hidden
                className="bg-line-strong hidden h-5 w-px sm:block"
              />
              <StepTile kind="trigger" tone="purple" size="sm" />
              <DialogPrimitive.Title className="sr-only">
                Flow builder
              </DialogPrimitive.Title>
              <Input
                aria-label="Flow name"
                value={name}
                maxLength={AUTOMATION_NAME_MAX}
                placeholder={placeholder}
                onChange={(event) => setName(event.target.value)}
                className="hover:border-line-strong focus-visible:border-ring min-w-0 flex-1 border-transparent bg-transparent text-[15px] font-medium"
              />
              <label className="caption-style text-soft hidden cursor-pointer items-center gap-1.5 sm:flex">
                <Checkbox
                  checked={enabled}
                  onCheckedChange={(state) => setEnabled(state === true)}
                  aria-label="The flow is on"
                />
                On
              </label>
              <Popover open={adding} onOpenChange={setAdding}>
                <PopoverTrigger asChild>
                  <Button variant="secondary" size="sm" className="lg:hidden">
                    <PlusIcon aria-hidden className="size-3" />
                    Step
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end">
                  <StepMenu
                    canAdd={canAdd}
                    onPick={(kind) => {
                      setAdding(false);
                      addFromPalette(kind);
                    }}
                  />
                </PopoverContent>
              </Popover>
              <span className="caption-style text-subtle hidden md:inline">
                {saving
                  ? "Saving…"
                  : dirty
                    ? "Unsaved changes"
                    : savedId
                      ? "All changes saved"
                      : ""}
              </span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void save()}
                disabled={saving}
              >
                {saving ? "Saving…" : "Save flow"}
              </Button>
            </div>
            {confirmClose && (
              <div
                role="alert"
                className="border-line-strong flex flex-wrap items-center gap-2 border-t bg-(--tag-amber-bg) px-4 py-2"
              >
                <span className="caption-style mr-auto text-(--tag-amber-text)">
                  This flow has unsaved changes.
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClose(false)}
                >
                  Keep editing
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger hover:text-danger"
                  onClick={onClose}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    setConfirmClose(false);
                    if (await save()) onClose();
                  }}
                >
                  Save and close
                </Button>
              </div>
            )}
            {api.error && (
              <div
                role="alert"
                className="border-line-strong flex items-center gap-2 border-t px-4 py-2"
              >
                <span className="caption-style text-danger mr-auto leading-[1.4]">
                  {api.error}
                </span>
                <Button variant="ghost" size="sm" onClick={api.clearError}>
                  Dismiss
                </Button>
              </div>
            )}
            {notice && !confirmClose && (
              <div
                role={notice.tone === "error" ? "alert" : "status"}
                className="border-line-strong flex items-center gap-2 border-t px-4 py-2"
              >
                <span
                  className={cn(
                    "caption-style mr-auto leading-[1.4]",
                    notice.tone === "error" ? "text-danger" : "text-success",
                  )}
                >
                  {notice.text}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setNotice(null)}
                >
                  Dismiss
                </Button>
              </div>
            )}
          </header>

          <div className="flex min-h-0 flex-1">
            <StepPalette
              className="hidden lg:flex"
              canAdd={canAdd}
              onAdd={(kind) => addFromPalette(kind)}
              onBranchOn={(column) =>
                addFromPalette("condition", {
                  column_id: column.id,
                  op: conditionOps(column.type)[0],
                  value: null,
                })
              }
              columns={columns}
              ready={ready}
            />

            <FlowUiContext.Provider value={ui}>
              <div
                ref={wrapper}
                className="relative min-w-0 flex-1"
                onDragOver={(event) => {
                  if (event.dataTransfer.types.includes(DRAG_TYPE)) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={onDrop}
              >
                <ReactFlow<CanvasNode, CanvasEdge>
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onConnect={onConnect}
                  onConnectEnd={onConnectEnd}
                  isValidConnection={isValidConnection}
                  onPaneClick={() => setQuickAdd(null)}
                  deleteKeyCode={["Backspace", "Delete"]}
                  fitView
                  fitViewOptions={{ padding: 0.35, maxZoom: 1 }}
                  minZoom={0.3}
                  maxZoom={1.6}
                  snapToGrid
                  snapGrid={[10, 10]}
                  attributionPosition="bottom-right"
                  className="bg-background"
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={22}
                    size={1.2}
                    color="var(--faint)"
                  />
                  <Panel position="bottom-left" className="m-3!">
                    <div className="border-line-strong bg-card flex items-center gap-0.5 rounded-xl border p-1 shadow-sm">
                      <CanvasButton
                        label="Zoom in"
                        onClick={() => void flowApi.zoomIn({ duration: 200 })}
                      >
                        <ZoomInIcon aria-hidden className="size-4" />
                      </CanvasButton>
                      <CanvasButton
                        label="Zoom out"
                        onClick={() => void flowApi.zoomOut({ duration: 200 })}
                      >
                        <ZoomOutIcon aria-hidden className="size-4" />
                      </CanvasButton>
                      <CanvasButton
                        label="Fit to screen"
                        onClick={() =>
                          void flowApi.fitView({
                            padding: 0.3,
                            maxZoom: 1,
                            duration: 300,
                          })
                        }
                      >
                        <FitIcon aria-hidden className="size-4" />
                      </CanvasButton>
                      <span
                        aria-hidden
                        className="bg-line-strong mx-1 h-5 w-px"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={tidy}
                        disabled={empty}
                      >
                        Tidy up
                      </Button>
                    </div>
                  </Panel>
                  <Panel position="top-right" className="m-3!">
                    <div className="border-line-strong bg-card flex items-center gap-2 rounded-xl border py-1 pr-1 pl-3 shadow-sm">
                      <span className="caption-style text-subtle hidden sm:inline">
                        Preview with
                      </span>
                      <Select
                        value={previewId ?? NO_PREVIEW}
                        onValueChange={(value) =>
                          setPreviewId(value === NO_PREVIEW ? null : value)
                        }
                      >
                        <SelectTrigger
                          aria-label="Preview the path an item takes"
                          className="h-7 w-[12em] max-w-[50vw]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_PREVIEW}>No item</SelectItem>
                          {items.slice(0, PREVIEW_LIMIT).map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </Panel>
                  {empty && (
                    <Panel position="bottom-center" className="mb-16!">
                      <div className="border-line-strong bg-card shadow-overlay flex w-[min(40em,calc(100vw-2rem))] flex-col gap-3 rounded-xl border p-4">
                        <div className="flex flex-col gap-1.5">
                          <h2>Start from a template</h2>
                          <span className="caption-style text-soft leading-[1.4]">
                            Or press + under the trigger to add your first step.
                            Templates use this board&apos;s columns where they
                            can.
                          </span>
                        </div>
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {FLOW_TEMPLATES.map((template) => {
                            const usable =
                              template.id !== "cv-intake" ||
                              columns.some((column) => column.type === "file");
                            return (
                              <li key={template.id}>
                                <button
                                  type="button"
                                  disabled={!usable}
                                  onClick={() => applyTemplate(template.id)}
                                  title={
                                    usable
                                      ? undefined
                                      : "Needs a Files column on the board."
                                  }
                                  className="border-line-strong hover:border-ring focus-visible:ring-ring/60 ease-power3-out flex h-full w-full flex-col items-start gap-2.5 rounded-lg border p-3 text-left transition-[border-color] duration-150 outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-45"
                                >
                                  <span className="flex -space-x-1.5">
                                    {template.kinds.map((kind) => (
                                      <StepTile
                                        key={kind}
                                        kind={kind}
                                        tone={STEP_META[kind].tone}
                                        size="sm"
                                      />
                                    ))}
                                  </span>
                                  <span className="text-[13px] leading-none font-medium">
                                    {template.title}
                                  </span>
                                  <span className="caption-style text-subtle leading-[1.4]">
                                    {template.blurb}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </Panel>
                  )}
                </ReactFlow>

                {quickAdd && (
                  <>
                    <button
                      type="button"
                      aria-label="Close the step menu"
                      className="fixed inset-0 z-10 cursor-default"
                      onClick={() => setQuickAdd(null)}
                    />
                    <div
                      style={{
                        left: Math.min(quickAdd.x, window.innerWidth - 300),
                        top: Math.min(quickAdd.y, window.innerHeight - 380),
                      }}
                      className="border-line-strong bg-popover shadow-overlay fixed z-20 rounded-xl border"
                    >
                      <StepMenu
                        canAdd={canAdd}
                        onPick={(kind) => {
                          const point = flowApi.screenToFlowPosition({
                            x: quickAdd.x,
                            y: quickAdd.y,
                          });
                          const id = newStepId();
                          const position = {
                            x: point.x - NODE_WIDTH / 2,
                            y: point.y,
                          };
                          setNodes((current) => [
                            ...current.map((node) =>
                              node.selected
                                ? { ...node, selected: false }
                                : node,
                            ),
                            {
                              id,
                              type: "step",
                              position,
                              data: {
                                kind,
                                config: defaultStepConfig(
                                  kind,
                                  columns,
                                  trigger,
                                ),
                              },
                              selected: true,
                            },
                          ]);
                          setEdges((current) => [
                            ...current,
                            edgeFor(quickAdd.from, quickAdd.handle, id),
                          ]);
                          setQuickAdd(null);
                        }}
                      />
                    </div>
                  </>
                )}

                {inspector && belowLg && (
                  <div className="border-line-strong bg-popover shadow-overlay absolute inset-x-0 bottom-0 z-10 max-h-[60%] overflow-y-auto rounded-t-xl border-t">
                    {inspector}
                  </div>
                )}
              </div>
            </FlowUiContext.Provider>

            {!belowLg && (
              <aside className="border-line-strong bg-popover flex w-[23em] shrink-0 flex-col overflow-y-auto border-l">
                {inspector ?? (
                  <div className="flex flex-col">
                    <div className="border-line-strong flex flex-col gap-1.5 border-b p-4">
                      <h2>How this flow works</h2>
                      <span className="caption-style text-soft leading-[1.45]">
                        It starts at the trigger and follows the lines down. An
                        If step sends the item down Yes or No. Select any step
                        to change it, and press Delete to remove it.
                      </span>
                    </div>
                    {(issues.count > 0 || issues.unconnected.size > 0) && (
                      <div className="border-line-strong flex flex-col gap-2 border-b p-4">
                        <h3 className="eyebrow-style text-subtle text-[10px]">
                          To check
                        </h3>
                        <ul className="flex flex-col gap-1.5">
                          {issues.trigger && (
                            <li className="caption-style text-warning leading-[1.4]">
                              Trigger: {issues.trigger}
                            </li>
                          )}
                          {issues.general && (
                            <li className="caption-style text-warning leading-[1.4]">
                              {issues.general}
                            </li>
                          )}
                          {flow.steps.map((step) =>
                            issues.steps.has(step.id) ? (
                              <li key={step.id}>
                                <button
                                  type="button"
                                  className="caption-style text-warning text-left leading-[1.4] hover:underline"
                                  onClick={() =>
                                    setNodes((current) =>
                                      current.map((node) => ({
                                        ...node,
                                        selected: node.id === step.id,
                                      })),
                                    )
                                  }
                                >
                                  {STEP_META[step.kind].title}:{" "}
                                  {issues.steps.get(step.id)}
                                </button>
                              </li>
                            ) : null,
                          )}
                          {issues.unconnected.size > 0 && (
                            <li className="caption-style text-subtle leading-[1.4]">
                              {issues.unconnected.size}{" "}
                              {issues.unconnected.size === 1
                                ? "step isn't"
                                : "steps aren't"}{" "}
                              connected and won&apos;t run.
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                    {preview && previewItem && (
                      <div className="border-line-strong flex flex-col gap-1.5 border-b p-4">
                        <h3 className="eyebrow-style text-subtle text-[10px]">
                          Preview
                        </h3>
                        <span className="caption-style text-soft leading-[1.45]">
                          The highlighted path is what {previewItem.name} would
                          go through right now. Previews only check If steps;
                          nothing is sent or changed.
                        </span>
                      </div>
                    )}
                    <div className="flex flex-col gap-2 p-4">
                      <h3 className="eyebrow-style text-subtle text-[10px]">
                        Recent runs
                      </h3>
                      {recent.length === 0 ? (
                        <span className="caption-style text-subtle leading-[1.45]">
                          {savedId
                            ? "No runs yet. It runs the next time the trigger happens."
                            : "Save the flow to start it running."}
                        </span>
                      ) : (
                        <ul className="divide-line-strong flex flex-col divide-y">
                          {recent.map((job) => {
                            const status = jobStatus(job);
                            return (
                              <li
                                key={job.id}
                                className="flex flex-col gap-1 py-2"
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[13px] font-medium">
                                    {items.find(
                                      (item) => item.id === job.item_id,
                                    )?.name ?? "Deleted item"}
                                  </span>
                                  <span className="caption-style text-subtle shrink-0">
                                    {jobAgo(job.finished_at ?? job.created_at)}
                                  </span>
                                </span>
                                <span
                                  className={cn(
                                    "caption-style leading-[1.4]",
                                    status === "failed"
                                      ? "text-danger"
                                      : "text-soft",
                                  )}
                                >
                                  {summariseOutcome(
                                    job,
                                    { action: "flow" },
                                    columns,
                                  )}
                                </span>
                                {status === "failed" && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="self-start"
                                    onClick={() => api.retry(job.id)}
                                  >
                                    Retry from the failed step
                                  </Button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </aside>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
