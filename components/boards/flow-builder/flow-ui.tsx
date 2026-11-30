"use client";

import {
  createContext,
  useContext,
  type ComponentType,
  type SVGProps,
} from "react";
import type { Readiness } from "@/app/(app)/boards/automation-actions";
import type { BoardColumn } from "@/lib/columns";
import type { FlowHandle, StepKind } from "@/lib/flow-graph";
import {
  SERVICE_META,
  STEP_META,
  type FlowIssues,
  type PreviewPath,
  type Service,
  type Tone,
  type TriggerSpec,
} from "@/lib/flows";
import { cn } from "@/lib/utils";
import BoltIcon from "@/public/assets/images/automations/bolt.svg";
import BranchIcon from "@/public/assets/images/automations/branch.svg";
import CellIcon from "@/public/assets/images/automations/cell.svg";
import MailIcon from "@/public/assets/images/automations/mail.svg";
import MessageIcon from "@/public/assets/images/automations/message.svg";
import SparklesIcon from "@/public/assets/images/automations/sparkles.svg";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

export const STEP_ICONS: Record<StepKind | "trigger", Icon> = {
  trigger: BoltIcon,
  condition: BranchIcon,
  set_cell: CellIcon,
  ai_extract: SparklesIcon,
  send_email: MailIcon,
  send_sms: MessageIcon,
};

export const TONE_CLASS: Record<Tone, string> = {
  purple:
    "border-(--tag-purple-border) bg-(--tag-purple-bg) text-(--tag-purple-text)",
  amber:
    "border-(--tag-amber-border) bg-(--tag-amber-bg) text-(--tag-amber-text)",
  blue: "border-(--tag-blue-border) bg-(--tag-blue-bg) text-(--tag-blue-text)",
  teal: "border-(--tag-teal-border) bg-(--tag-teal-bg) text-(--tag-teal-text)",
  green:
    "border-(--tag-green-border) bg-(--tag-green-bg) text-(--tag-green-text)",
  orange:
    "border-(--tag-orange-border) bg-(--tag-orange-bg) text-(--tag-orange-text)",
};

export function StepTile({
  kind,
  tone,
  size = "md",
}: {
  kind: StepKind | "trigger";
  tone: Tone;
  size?: "sm" | "md";
}) {
  const Icon = STEP_ICONS[kind];
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center border",
        size === "md" ? "size-8 rounded-lg" : "size-6 rounded-md",
        TONE_CLASS[tone],
      )}
    >
      <Icon className={size === "md" ? "size-4" : "size-3.5"} />
    </span>
  );
}

export const serviceReady = (ready: Readiness | null, service: Service) =>
  ready === null ||
  (service === "resend"
    ? ready.email
    : service === "twilio"
      ? ready.sms
      : ready.ai);

export function ServiceChip({
  service,
  ready,
}: {
  service: Service;
  ready: Readiness | null;
}) {
  const ok = serviceReady(ready, service);
  return (
    <span
      title={
        ok
          ? `Sent with ${SERVICE_META[service].name}`
          : SERVICE_META[service].setup
      }
      className={cn(
        "caption-style inline-flex h-[20px] items-center gap-1.5 rounded-full border px-1.5 text-[11px]",
        ok
          ? "border-line-strong text-soft"
          : "border-(--tag-amber-border) bg-(--tag-amber-bg) text-(--tag-amber-text)",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          ok ? "bg-success" : "bg-warning",
        )}
      />
      {SERVICE_META[service].name}
      {!ok && " · not set up"}
    </span>
  );
}

export type NodeRuns = { ok: number; failed: number };

export type FlowUi = {
  columns: BoardColumn[];
  trigger: TriggerSpec;
  issues: FlowIssues;
  strict: boolean;
  ready: Readiness | null;
  runs: Map<string, NodeRuns>;
  preview: PreviewPath | null;
  usedHandles: (nodeId: string) => Set<FlowHandle>;
  canAdd: (kind: StepKind) => boolean;
  addAfter: (from: string, handle: FlowHandle, kind: StepKind) => void;
};

export const FlowUiContext = createContext<FlowUi | null>(null);

export function useFlowUi() {
  const value = useContext(FlowUiContext);
  if (!value) throw new Error("useFlowUi needs a FlowUiContext provider");
  return value;
}

export const addableKinds = (canAdd: (kind: StepKind) => boolean) =>
  (Object.keys(STEP_META) as StepKind[]).map((kind) => ({
    kind,
    meta: STEP_META[kind],
    enabled: canAdd(kind),
  }));
