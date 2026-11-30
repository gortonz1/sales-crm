"use client";

import type { DragEvent } from "react";
import type { Readiness } from "@/app/(app)/boards/automation-actions";
import { typeLabel, type BoardColumn } from "@/lib/columns";
import type { StepKind } from "@/lib/flow-graph";
import { SERVICE_META, type Service, type StepGroup } from "@/lib/flows";
import { cn } from "@/lib/utils";
import { addableKinds, serviceReady, StepTile } from "./flow-ui";

export const DRAG_TYPE = "application/x-crm-flow-step";

const GROUPS: StepGroup[] = ["Logic", "Board", "Messages"];
const SERVICES: Service[] = ["resend", "twilio", "claude"];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="eyebrow-style text-subtle px-1 text-[10px]">{title}</h3>
      {children}
    </section>
  );
}

export default function StepPalette({
  canAdd,
  onAdd,
  onBranchOn,
  columns,
  ready,
  className,
}: {
  canAdd: (kind: StepKind) => boolean;
  onAdd: (kind: StepKind) => void;
  onBranchOn: (column: BoardColumn) => void;
  columns: BoardColumn[];
  ready: Readiness | null;
  className?: string;
}) {
  const kinds = addableKinds(canAdd);
  const startDrag = (kind: StepKind) => (event: DragEvent) => {
    event.dataTransfer.setData(DRAG_TYPE, kind);
    event.dataTransfer.effectAllowed = "move";
  };

  return (
    <aside
      className={cn(
        "border-line-strong bg-sidebar flex w-[16.5em] shrink-0 flex-col gap-6 overflow-y-auto border-r p-3",
        className,
      )}
    >
      <Section title="Add a step">
        <span className="caption-style text-subtle px-1 leading-[1.45]">
          Drag onto the canvas, or click to add after the selected step.
        </span>
        {GROUPS.map((group) => (
          <ul key={group} className="flex flex-col gap-1.5">
            {kinds
              .filter((entry) => entry.meta.group === group)
              .map(({ kind, meta, enabled }) => (
                <li key={kind}>
                  <button
                    type="button"
                    draggable={enabled}
                    disabled={!enabled}
                    onDragStart={startDrag(kind)}
                    onClick={() => onAdd(kind)}
                    title={
                      enabled
                        ? undefined
                        : "Only when the flow starts with a file being added."
                    }
                    className="border-line-strong bg-card hover:border-ring focus-visible:ring-ring/60 ease-power3-out flex w-full cursor-grab items-start gap-2.5 rounded-lg border p-2 text-left transition-[border-color,opacity] duration-150 outline-none focus-visible:ring-2 active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <StepTile kind={kind} tone={meta.tone} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-center justify-between gap-2 text-[13px] leading-none font-medium">
                        {meta.title}
                        {meta.service && (
                          <span className="caption-style text-subtle text-[11px] font-normal">
                            {SERVICE_META[meta.service].name}
                          </span>
                        )}
                      </span>
                      <span className="caption-style text-subtle text-[11px] leading-[1.35]">
                        {meta.blurb}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        ))}
      </Section>

      <Section title="Board columns">
        {columns.length === 0 ? (
          <span className="caption-style text-subtle px-1 leading-[1.45]">
            This board has no columns yet.
          </span>
        ) : (
          <>
            <span className="caption-style text-subtle px-1 leading-[1.45]">
              Click one to branch on it.
            </span>
            <ul className="flex flex-col">
              {columns.map((column) => (
                <li key={column.id}>
                  <button
                    type="button"
                    onClick={() => onBranchOn(column)}
                    className="hover:bg-overlay/4 focus-visible:ring-ring/60 flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1.5 text-left outline-none focus-visible:ring-2"
                  >
                    <span className="truncate text-[13px]">{column.label}</span>
                    <span className="caption-style text-subtle shrink-0 text-[11px]">
                      {typeLabel(column.type)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section title="Connected services">
        <ul className="flex flex-col gap-1.5">
          {SERVICES.map((service) => {
            const ok = serviceReady(ready, service);
            return (
              <li
                key={service}
                title={ok ? undefined : SERVICE_META[service].setup}
                className="flex items-center justify-between gap-2 px-1"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      ok ? "bg-success" : "bg-warning",
                    )}
                  />
                  <span className="truncate text-[13px]">
                    {SERVICE_META[service].name}
                  </span>
                  <span className="caption-style text-subtle text-[11px]">
                    {SERVICE_META[service].does}
                  </span>
                </span>
                <span
                  className={cn(
                    "caption-style shrink-0 text-[11px]",
                    ok ? "text-soft" : "text-warning",
                  )}
                >
                  {ready === null ? "…" : ok ? "Ready" : "Not set up"}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>
    </aside>
  );
}
