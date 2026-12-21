"use client";

import { useMemo, useState } from "react";
import ActivityHeatmap, {
  type ActivityDatum,
} from "@/components/_common/activity-heatmap";
import {
  COLD_COLOR,
  stageColor,
  type Lead,
  type LeadStage,
} from "@/lib/leads";

const MAX_LISTED = 5;
const RECRUITED_STAGES = ["recruiting", "started"];
const DAY_MS = 86_400_000;
const MIN_DAYS = 365;

const londonDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Europe/London",
});

const londonTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/London",
});

const formatLeads = (value: number) =>
  `${value} ${value === 1 ? "lead" : "leads"}`;

const leadColor = (lead: Lead) =>
  lead.active ? stageColor(lead.stage) : COLD_COLOR;

const percent = (count: number, total: number) =>
  total ? `${Math.round((count / total) * 100)}%` : "—";

function Headline({
  label,
  value,
  detail,
  color,
}: {
  label: string;
  value: string;
  detail: string;
  color?: string;
}) {
  return (
    <div className="border-line-strong bg-card flex min-w-0 flex-col gap-2 rounded-xl border p-4">
      <span className="caption-style text-subtle flex items-center gap-1.5 font-medium">
        {color && (
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
        )}
        <span className="truncate">{label}</span>
      </span>
      <span className="text-[28px] leading-none font-medium tabular-nums">
        {value}
      </span>
      <span className="caption-style text-subtle">{detail}</span>
    </div>
  );
}

export default function LeadsActivity({
  leads,
  stages,
}: {
  leads: Lead[];
  stages: LeadStage[];
}) {
  const [now] = useState(() => Date.now());
  const stageLabels = useMemo<Record<string, string>>(
    () => Object.fromEntries(stages.map((stage) => [stage.id, stage.label])),
    [stages],
  );
  const stageOrder = useMemo<Record<string, number>>(
    () =>
      Object.fromEntries(stages.map((stage) => [stage.id, stage.position])),
    [stages],
  );
  const byDay = useMemo(() => {
    const days = new Map<string, Lead[]>();
    for (const lead of leads) {
      const day = londonDay.format(new Date(lead.submitted_at));
      days.set(day, [...(days.get(day) ?? []), lead]);
    }
    for (const list of days.values())
      list.sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
    return days;
  }, [leads]);
  const data = useMemo<ActivityDatum[]>(
    () =>
      Array.from(byDay, ([date, list]) => ({ date, value: list.length })),
    [byDay],
  );
  const days = useMemo(() => {
    const earliest = leads.reduce(
      (min, lead) => Math.min(min, new Date(lead.submitted_at).getTime()),
      now,
    );
    return Math.max(MIN_DAYS, Math.ceil((now - earliest) / DAY_MS) + 2);
  }, [leads, now]);
  const shownStages = stages.filter((stage) =>
    leads.some((lead) => lead.active && lead.stage === stage.id),
  );
  const coldCount = leads.filter((lead) => !lead.active).length;
  const recruited = leads.filter(
    (lead) => lead.active && RECRUITED_STAGES.includes(lead.stage),
  );
  const startedCount = recruited.filter(
    (lead) => lead.stage === "started",
  ).length;
  const inProgressCount = leads.length - recruited.length - coldCount;
  const total = leads.length;
  const ofTotal = (count: number) => `${count} of ${total}`;

  function cellColors(date: string) {
    return [...(byDay.get(date) ?? [])]
      .sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          (stageOrder[b.stage] ?? 0) - (stageOrder[a.stage] ?? 0),
      )
      .map(leadColor);
  }

  function renderLeads(date: string) {
    const list = byDay.get(date) ?? [];
    const hidden = list.length - MAX_LISTED;
    return (
      <ul className="border-border mt-2 flex w-[18em] max-w-full flex-col gap-2 border-t pt-2">
        {list.slice(0, MAX_LISTED).map((lead) => (
          <li key={lead.id} className="flex min-w-0 flex-col gap-0.5">
            <span className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="truncate text-xs font-medium">{lead.name}</span>
              <span className="text-muted-foreground shrink-0 text-[10px] tabular-nums">
                {londonTime.format(new Date(lead.submitted_at))}
              </span>
            </span>
            {lead.organisation && (
              <span className="text-soft truncate text-[11px]">
                {lead.organisation}
              </span>
            )}
            <span className="text-muted-foreground flex items-center gap-1.5 text-[10px]">
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: leadColor(lead) }}
              />
              {stageLabels[lead.stage] ?? lead.stage}
              {!lead.active && " · Gone cold"}
            </span>
          </li>
        ))}
        {hidden > 0 && (
          <li className="text-muted-foreground text-[10px]">
            and {hidden} more
          </li>
        )}
      </ul>
    );
  }

  const legend = (
    <ul
      aria-label="Square colours"
      className="flex flex-wrap items-center gap-x-3 gap-y-1"
    >
      {shownStages.map((stage) => (
        <li key={stage.id} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 rounded-[1px]"
            style={{ backgroundColor: stageColor(stage.id) }}
          />
          {stage.label}
        </li>
      ))}
      {coldCount > 0 && (
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 rounded-[1px]"
            style={{ backgroundColor: COLD_COLOR }}
          />
          Gone cold
        </li>
      )}
    </ul>
  );

  return (
    <div className="h-full overflow-auto">
      <div className="flex max-w-[64em] flex-col gap-6 px-4 py-6">
        <div className="flex flex-col gap-1">
          <p className="font-medium">When leads came in</p>
          <p className="caption-style text-subtle">
            Every lead in the stage tab above, on the day it was submitted,
            coloured like the board. A day with several leads is split between
            their colours.
            {coldCount > 0 &&
              ` Includes ${coldCount} that ${coldCount === 1 ? "has" : "have"} gone cold, which the board hides unless you tick “Show dead leads”.`}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Headline
            label="Leads"
            value={String(total)}
            detail="In the stage tab above"
          />
          <Headline
            label="Recruiting or started"
            value={percent(recruited.length, total)}
            detail={`${ofTotal(recruited.length)} · ${startedCount} started`}
            color={stageColor("started")}
          />
          <Headline
            label="Still in progress"
            value={percent(inProgressCount, total)}
            detail={`${ofTotal(inProgressCount)} at an earlier stage`}
            color={stageColor("genuine-lead")}
          />
          <Headline
            label="Gone cold"
            value={percent(coldCount, total)}
            detail={`${ofTotal(coldCount)} no longer active`}
            color={COLD_COLOR}
          />
        </div>
        <ActivityHeatmap
          showStats={false}
          data={data}
          days={days}
          cellSize={14}
          color="var(--link)"
          formatValue={formatLeads}
          tooltipContent={renderLeads}
          cellColors={cellColors}
          legend={legend}
        />
      </div>
    </div>
  );
}
