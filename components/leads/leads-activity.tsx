"use client";

import { useMemo } from "react";
import ActivityHeatmap, {
  type ActivityDatum,
} from "@/components/_common/activity-heatmap";
import {
  EMPLOYER_ENQUIRY,
  stageColor,
  type Lead,
  type LeadStage,
} from "@/lib/leads";

const MAX_LISTED = 5;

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

export default function LeadsActivity({
  leads,
  stages,
}: {
  leads: Lead[];
  stages: LeadStage[];
}) {
  const stageLabels = useMemo<Record<string, string>>(
    () => Object.fromEntries(stages.map((stage) => [stage.id, stage.label])),
    [stages],
  );
  const byDay = useMemo(() => {
    const days = new Map<string, Lead[]>();
    for (const lead of leads) {
      if (lead.enquiry_type !== EMPLOYER_ENQUIRY) continue;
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
                style={{ backgroundColor: stageColor(lead.stage) }}
              />
              {stageLabels[lead.stage] ?? lead.stage}
              {!lead.active && " · No longer active"}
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

  return (
    <div className="h-full overflow-auto">
      <div className="flex max-w-[64em] flex-col gap-6 px-4 py-6">
        <div className="flex flex-col gap-1">
          <p className="font-medium">When employer leads came in</p>
          <p className="caption-style text-subtle">
            Employer enquiries from the website contact form, by the day they
            were submitted, over the last 12 months. Follows the stage tab and
            search above.
          </p>
        </div>
        <ActivityHeatmap
          data={data}
          days={365}
          cellSize={14}
          color="var(--link)"
          formatValue={formatLeads}
          tooltipContent={renderLeads}
        />
      </div>
    </div>
  );
}
