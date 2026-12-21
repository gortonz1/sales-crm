"use client";

import { useMemo } from "react";
import ActivityHeatmap, {
  type ActivityDatum,
} from "@/components/_common/activity-heatmap";
import { EMPLOYER_ENQUIRY, type Lead } from "@/lib/leads";

const londonDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Europe/London",
});

const formatLeads = (value: number) =>
  `${value} ${value === 1 ? "lead" : "leads"}`;

export default function LeadsActivity({ leads }: { leads: Lead[] }) {
  const employerLeads = useMemo(
    () => leads.filter((lead) => lead.enquiry_type === EMPLOYER_ENQUIRY),
    [leads],
  );
  const data = useMemo<ActivityDatum[]>(() => {
    const counts = new Map<string, number>();
    for (const lead of employerLeads) {
      const day = londonDay.format(new Date(lead.submitted_at));
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return Array.from(counts, ([date, value]) => ({ date, value }));
  }, [employerLeads]);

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
        />
      </div>
    </div>
  );
}
