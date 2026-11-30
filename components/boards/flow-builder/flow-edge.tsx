"use client";

import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";
import { cn } from "@/lib/utils";
import XIcon from "@/public/assets/images/companies/detail/x.svg";
import { useFlowUi } from "./flow-ui";
import type { CanvasEdge } from "./flow-nodes";

export function FlowEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
  markerEnd,
}: EdgeProps<CanvasEdge>) {
  const ui = useFlowUi();
  const { deleteElements } = useReactFlow();
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 16,
    offset: 24,
  });
  const branch =
    data?.handle === "yes" || data?.handle === "no" ? data.handle : null;
  const lit = ui.preview?.edges.has(id) ?? false;
  const dimmed = ui.preview !== null && !lit;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={cn(
          lit && "motion-safe:animate-flow-dash [stroke-dasharray:6_6]",
        )}
        style={{
          stroke: selected
            ? "var(--primary)"
            : lit
              ? "var(--success)"
              : branch === "yes"
                ? "color-mix(in srgb, var(--success) 55%, var(--faint))"
                : branch === "no"
                  ? "color-mix(in srgb, var(--danger) 55%, var(--faint))"
                  : undefined,
          strokeWidth: selected || lit ? 2 : 1.5,
          opacity: dimmed ? 0.3 : 1,
        }}
      />
      <EdgeLabelRenderer>
        {branch && (
          <span
            style={{
              transform: `translate(-50%, 0) translate(${sourceX}px, ${sourceY + 14}px)`,
            }}
            className={cn(
              "caption-style pointer-events-none absolute rounded-full border px-1.5 py-0.5 text-[10px]",
              branch === "yes"
                ? "border-(--tag-green-border) bg-(--tag-green-bg) text-(--tag-green-text)"
                : "border-(--tag-red-border) bg-(--tag-red-bg) text-(--tag-red-text)",
              dimmed && "opacity-40",
            )}
          >
            {branch === "yes" ? "Yes" : "No"}
          </span>
        )}
        {selected && (
          <button
            type="button"
            aria-label="Remove this connection"
            onClick={() => deleteElements({ edges: [{ id }] })}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            className="nodrag nopan border-primary bg-card text-foreground hover:bg-muted pointer-events-auto absolute flex size-6 items-center justify-center rounded-full border shadow-sm"
          >
            <XIcon aria-hidden className="size-3" />
          </button>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

export const edgeTypes = { flow: FlowEdgeView };
