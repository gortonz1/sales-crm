"use client";

import { useState, type ReactNode } from "react";
import {
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/_ui/popover";
import type { FlowHandle, StepKind } from "@/lib/flow-graph";
import { TRIGGER_NODE } from "@/lib/flow-graph";
import {
  describeFlowTrigger,
  describeStep,
  STEP_META,
  TRIGGER_TONE,
} from "@/lib/flows";
import type { Json } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import PlusIcon from "@/public/assets/images/_common/plus.svg";
import { ServiceChip, StepTile, useFlowUi, type NodeRuns } from "./flow-ui";
import StepMenu from "./step-menu";

export type StepNodeData = { kind: StepKind; config: Record<string, Json> };
export type StepNode = Node<StepNodeData, "step">;
export type TriggerNode = Node<Record<string, never>, "trigger">;
export type CanvasNode = StepNode | TriggerNode;
export type CanvasEdge = Edge<{ handle: FlowHandle }, "flow">;

export const NODE_WIDTH = 272;

const handleClass =
  "size-2.5! min-h-0! min-w-0! rounded-full! border-2! border-card! bg-faint! transition-[background-color,transform] duration-150 hover:scale-125 hover:bg-primary!";

function AddButton({
  from,
  handle,
  label,
  className,
}: {
  from: string;
  handle: FlowHandle;
  label?: string;
  className?: string;
}) {
  const ui = useFlowUi();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label ? `Add a step on ${label}` : "Add the next step"}
          className={cn(
            "nodrag nopan group/add absolute top-[calc(100%+6px)] flex -translate-x-1/2 flex-col items-center",
            className,
          )}
        >
          <span aria-hidden className="bg-line-strong h-3 w-px" />
          <span
            className={cn(
              "border-line-strong bg-card text-soft group-hover/add:border-primary group-hover/add:text-foreground group-focus-visible/add:ring-ring/60 ease-power3-out flex h-6 items-center gap-1 rounded-full border px-2 shadow-sm transition-[border-color,color] duration-150 group-focus-visible/add:ring-2",
              open && "border-primary text-foreground",
            )}
          >
            <PlusIcon aria-hidden className="size-3" />
            {label && (
              <span className="caption-style text-[11px]">{label}</span>
            )}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" side="bottom" className="nodrag nopan">
        <StepMenu
          canAdd={ui.canAdd}
          onPick={(kind) => {
            setOpen(false);
            ui.addAfter(from, handle, kind);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function RunsChip({ runs }: { runs: NodeRuns | undefined }) {
  if (!runs || (!runs.ok && !runs.failed)) return null;
  return (
    <span
      title={`${runs.ok} completed, ${runs.failed} failed in recent runs`}
      className="caption-style text-subtle ml-auto inline-flex items-center gap-1.5 text-[11px]"
    >
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="bg-success size-1.5 rounded-full" />
        {runs.ok}
      </span>
      {runs.failed > 0 && (
        <span className="text-danger inline-flex items-center gap-1">
          <span aria-hidden className="bg-danger size-1.5 rounded-full" />
          {runs.failed}
        </span>
      )}
    </span>
  );
}

function NodeCard({
  id,
  selected,
  eyebrow,
  title,
  summary,
  tile,
  footer,
  issue,
  muted,
  dimmed,
  lit,
  hasTarget,
  children,
}: {
  id: string;
  selected: boolean;
  eyebrow: string;
  title: string;
  summary: string;
  tile: ReactNode;
  footer?: ReactNode;
  issue: { text: string; strong: boolean } | null;
  muted?: string | null;
  dimmed: boolean;
  lit: boolean;
  hasTarget: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-node={id}
      style={{ width: NODE_WIDTH }}
      className={cn(
        "bg-card ease-power3-out relative rounded-xl border shadow-[0px_1px_0px_0px_rgba(255,255,255,0.04)_inset,0px_8px_24px_-12px_var(--shadow)] transition-[border-color,box-shadow,opacity] duration-200",
        selected
          ? "border-primary shadow-[0px_0px_0px_4px_color-mix(in_srgb,var(--primary)_18%,transparent),0px_8px_24px_-12px_var(--shadow)]"
          : issue?.strong
            ? "border-danger/70"
            : lit
              ? "border-success/70"
              : "border-line-strong hover:border-ring",
        dimmed && "opacity-35",
      )}
    >
      {hasTarget && (
        <Handle type="target" position={Position.Top} className={handleClass} />
      )}
      <div className="flex items-start gap-3 p-3">
        {tile}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
          <span className="eyebrow-style text-subtle text-[10px]">
            {eyebrow}
          </span>
          <span className="truncate text-[14px] leading-none font-medium">
            {title}
          </span>
          <span className="caption-style text-soft line-clamp-2 leading-[1.35]">
            {summary}
          </span>
        </div>
      </div>
      {(footer || issue || muted) && (
        <div className="border-line-strong flex flex-col gap-2 border-t px-3 py-2">
          {issue && (
            <span
              className={cn(
                "caption-style leading-[1.35]",
                issue.strong ? "text-danger" : "text-warning",
              )}
            >
              {issue.text}
            </span>
          )}
          {muted && (
            <span className="caption-style text-subtle leading-[1.35]">
              {muted}
            </span>
          )}
          {footer && <div className="flex items-center gap-2">{footer}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function TriggerNodeView({ selected }: NodeProps<TriggerNode>) {
  const ui = useFlowUi();
  const used = ui.usedHandles(TRIGGER_NODE);
  const issue = ui.issues.trigger;
  return (
    <NodeCard
      id={TRIGGER_NODE}
      selected={selected}
      eyebrow="When"
      title="Trigger"
      summary={describeFlowTrigger(ui.trigger, ui.columns)}
      tile={<StepTile kind="trigger" tone={TRIGGER_TONE} />}
      issue={issue ? { text: issue, strong: ui.strict } : null}
      dimmed={false}
      lit={ui.preview !== null}
      hasTarget={false}
      footer={
        ui.runs.get(TRIGGER_NODE) ? (
          <RunsChip runs={ui.runs.get(TRIGGER_NODE)} />
        ) : undefined
      }
    >
      <Handle
        type="source"
        id="next"
        position={Position.Bottom}
        className={handleClass}
      />
      {!used.has("next") && (
        <AddButton from={TRIGGER_NODE} handle="next" className="left-1/2" />
      )}
    </NodeCard>
  );
}

export function StepNodeView({ id, data, selected }: NodeProps<StepNode>) {
  const ui = useFlowUi();
  const meta = STEP_META[data.kind];
  const used = ui.usedHandles(id);
  const issue = ui.issues.steps.get(id) ?? null;
  const loose = ui.issues.unconnected.has(id);
  const branch = ui.preview?.branches.get(id);
  const inPath = ui.preview?.nodes.has(id) ?? false;
  const isCondition = data.kind === "condition";
  return (
    <NodeCard
      id={id}
      selected={selected}
      eyebrow={isCondition ? "If" : meta.group === "Messages" ? "Send" : "Then"}
      title={meta.title}
      summary={describeStep(
        { id, kind: data.kind, x: 0, y: 0, config: data.config },
        ui.columns,
      )}
      tile={<StepTile kind={data.kind} tone={meta.tone} />}
      issue={issue ? { text: issue, strong: ui.strict } : null}
      muted={
        loose
          ? "Not connected, so it won't run. Drag from a step's dot to this one."
          : branch
            ? `This item goes down ${branch === "yes" ? "Yes" : "No"}.`
            : null
      }
      dimmed={ui.preview !== null && !inPath}
      lit={inPath}
      hasTarget
      footer={
        meta.service || ui.runs.get(id) ? (
          <>
            {meta.service && (
              <ServiceChip service={meta.service} ready={ui.ready} />
            )}
            <RunsChip runs={ui.runs.get(id)} />
          </>
        ) : undefined
      }
    >
      {isCondition ? (
        <>
          <Handle
            type="source"
            id="yes"
            position={Position.Bottom}
            style={{ left: "28%" }}
            className={cn(handleClass, "bg-success!")}
          />
          <Handle
            type="source"
            id="no"
            position={Position.Bottom}
            style={{ left: "72%" }}
            className={cn(handleClass, "bg-danger!")}
          />
          {!used.has("yes") && (
            <AddButton
              from={id}
              handle="yes"
              label="Yes"
              className="left-[28%]"
            />
          )}
          {!used.has("no") && (
            <AddButton
              from={id}
              handle="no"
              label="No"
              className="left-[72%]"
            />
          )}
        </>
      ) : (
        <>
          <Handle
            type="source"
            id="next"
            position={Position.Bottom}
            className={handleClass}
          />
          {!used.has("next") && (
            <AddButton from={id} handle="next" className="left-1/2" />
          )}
        </>
      )}
    </NodeCard>
  );
}

export const nodeTypes = { trigger: TriggerNodeView, step: StepNodeView };
