"use client";

import { useMemo, useState, type ReactNode } from "react";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import { Input } from "@/components/_ui/input";
import { Label } from "@/components/_ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/_ui/tabs";
import LeadsTable from "./leads-table";
import LeadsBoard from "./leads-board";
import LeadDetail from "./lead-detail";
import LeadsTimeline from "./leads-timeline";
import LeadsActivity from "./leads-activity";
import NewLeadDialog from "./new-lead-dialog";
import { useLeadChecks } from "./use-lead-checks";
import ColumnsProvider from "@/components/sheet/columns-provider";
import type { CustomValue } from "@/components/sheet/custom-cell";
import {
  saveCustomValue,
  useBoardColumns,
} from "@/components/sheet/use-board-columns";
import { withCustom, type BoardColumn } from "@/lib/columns";
import { filePaths, removeFiles } from "@/lib/files";
import type { QrCodeOption } from "@/lib/qr-codes";
import { createClient } from "@/lib/supabase/client";
import { useCompaniesStore } from "@/stores/companies-store";
import {
  ALL,
  EMAIL_SOURCE,
  GENUINE,
  PIPELINE_STAGE_IDS,
  filterByStage,
  matchesSearch,
  type Lead,
  type LeadStage,
  type NewLead,
  type TimelineEvent,
} from "@/lib/leads";
import type { TablesUpdate } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import MenuIcon from "@/public/assets/images/_common/menu.svg";
import PlusIcon from "@/public/assets/images/_common/plus.svg";
import SearchIcon from "@/public/assets/images/_common/search.svg";

type View = "list" | "board" | "timeline" | "activity";

const VIEWS: { value: View; label: string }[] = [
  { value: "list", label: "List" },
  { value: "board", label: "Board" },
  { value: "timeline", label: "Timeline" },
  { value: "activity", label: "Activity" },
];
export type LeadPatch = Pick<
  TablesUpdate<"leads">,
  | "stage"
  | "active"
  | "notes"
  | "organisation"
  | "phone"
  | "interest"
  | "qr_code_id"
>;

export default function Leads({
  stages,
  initialLeads,
  initialEvents,
  title = "Website leads",
  defaultFilter = GENUINE,
  emptyMessage = "New contact-form enquiries from the website land here automatically.",
  subnav,
  board = "leads",
  initialColumns,
  canAdd = false,
  isAdmin = false,
  qrCodes = [],
}: {
  board?: "leads" | "ai-enquiries";
  initialColumns: BoardColumn[];
  isAdmin?: boolean;
  stages: LeadStage[];
  initialLeads: Lead[];
  initialEvents: TimelineEvent[];
  title?: string;
  defaultFilter?: string;
  emptyMessage?: string;
  subnav?: ReactNode;
  canAdd?: boolean;
  qrCodes?: QrCodeOption[];
}) {
  const setSidebarOpen = useCompaniesStore((state) => state.setSidebarOpen);
  const columnsApi = useBoardColumns(board, initialColumns);
  const [leads, setLeads] = useState(initialLeads);
  const [events, setEvents] = useState(initialEvents);
  const [filter, setFilter] = useState(defaultFilter);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("list");
  const [showDead, setShowDead] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkError = useLeadChecks(leads, applyChecked);

  const stageLabels = useMemo(
    () => Object.fromEntries(stages.map((s) => [s.id, s.label])),
    [stages],
  );
  const searched = useMemo(
    () => leads.filter((lead) => matchesSearch(lead, query)),
    [leads, query],
  );
  const visible = useMemo(
    () => filterByStage(searched, filter),
    [searched, filter],
  );
  const selected = leads.find((lead) => lead.id === selectedId) ?? null;
  const newCount = leads.filter((lead) => lead.stage === "new").length;
  const uncheckedIds = leads
    .filter((lead) => lead.stage === "new" && lead.ai_check === null)
    .map((lead) => lead.id);
  const tabs = [
    { value: GENUINE, label: "Genuine leads" },
    ...stages.map((stage) => ({
      value: stage.id,
      label: stage.id === "new" ? "To review" : stage.label,
    })),
    { value: ALL, label: "All enquiries" },
  ];
  const boardStages =
    filter === ALL
      ? stages
      : filter === GENUINE
        ? stages.filter((stage) => PIPELINE_STAGE_IDS.includes(stage.id))
        : stages.filter((stage) => stage.id === filter);
  const boardStageIds = new Set(boardStages.map((stage) => stage.id));
  const deadCount = searched.filter(
    (lead) => !lead.active && boardStageIds.has(lead.stage),
  ).length;
  const boardLeads = showDead
    ? searched
    : searched.filter((lead) => lead.active);

  async function updateLead(id: string, patch: LeadPatch) {
    const previous = leads.find((lead) => lead.id === id);
    if (!previous) return false;
    setError(null);
    setLeads((current) =>
      current.map((lead) => (lead.id === id ? { ...lead, ...patch } : lead)),
    );
    const { data, error } = await createClient()
      .from("leads")
      .update(patch)
      .eq("id", id)
      .select()
      .single();
    if (error || !data) {
      setLeads((current) =>
        current.map((lead) => (lead.id === id ? previous : lead)),
      );
      setError(
        `Couldn't save the change to ${previous.name}: ${error?.message ?? "no response"}`,
      );
      return false;
    }
    setLeads((current) =>
      current.map((lead) => (lead.id === id ? data : lead)),
    );
    const at = new Date().toISOString();
    const added: TimelineEvent[] = [];
    if (patch.stage !== undefined && patch.stage !== previous.stage) {
      added.push({
        lead_id: id,
        kind: "stage",
        from_stage: previous.stage,
        to_stage: patch.stage,
        body: null,
        created_at: at,
      });
    }
    if (patch.active !== undefined && patch.active !== previous.active) {
      added.push({
        lead_id: id,
        kind: "active",
        from_stage: null,
        to_stage: null,
        body: patch.active ? "Marked active" : "Marked no longer active",
        created_at: at,
      });
    }
    if (added.length) setEvents((current) => [...current, ...added]);
    return true;
  }

  function applyChecked(updated: Lead[]) {
    const byId = new Map(updated.map((lead) => [lead.id, lead]));
    const moved: TimelineEvent[] = leads.flatMap((lead) => {
      const next = byId.get(lead.id);
      return next && next.stage !== lead.stage
        ? [
            {
              lead_id: lead.id,
              kind: "stage",
              from_stage: lead.stage,
              to_stage: next.stage,
              body: null,
              created_at: next.stage_changed_at,
            },
          ]
        : [];
    });
    setLeads((current) => current.map((lead) => byId.get(lead.id) ?? lead));
    if (moved.length) setEvents((current) => [...current, ...moved]);
  }

  async function queueChecks(ids: string[]) {
    if (!ids.length) return;
    setError(null);
    const { error } = await createClient().rpc("queue_lead_checks", {
      lead_ids: ids,
    });
    if (error) {
      setError(`Couldn't start the AI check: ${error.message}`);
      return;
    }
    const queued = new Set(ids);
    setLeads((current) =>
      current.map((lead) =>
        queued.has(lead.id) && lead.ai_check !== "running"
          ? { ...lead, ai_check: "queued", ai_attempts: 0 }
          : lead,
      ),
    );
  }

  async function addLead(fields: NewLead) {
    setError(null);
    const { data, error } = await createClient()
      .from("leads")
      .insert({ ...fields, source: EMAIL_SOURCE })
      .select()
      .single();
    if (error || !data) {
      setError(`Couldn't add the lead: ${error?.message ?? "no response"}`);
      return false;
    }
    setLeads((current) =>
      [data, ...current].sort((a, b) =>
        b.submitted_at.localeCompare(a.submitted_at),
      ),
    );
    setEvents((current) => [
      ...current,
      {
        lead_id: data.id,
        kind: "received",
        from_stage: null,
        to_stage: data.stage,
        body: "Added by hand from an email",
        created_at: data.submitted_at,
      },
    ]);
    setQuery("");
    if (filterByStage([data], filter).length === 0) setFilter(data.stage);
    setSelectedId(data.id);
    return true;
  }

  async function deleteLead(id: string) {
    const previous = leads.find((lead) => lead.id === id);
    if (!previous) return "This lead is no longer in the list.";
    const { data, error } = await createClient()
      .from("leads")
      .delete()
      .eq("id", id)
      .select("id");
    if (error) return `Couldn't delete ${previous.name}: ${error.message}`;
    if (!data?.length)
      return "Only leads added by hand from an email can be deleted.";
    removeFiles(filePaths([previous])).catch(() => undefined);
    setSelectedId(null);
    setLeads((current) => current.filter((lead) => lead.id !== id));
    setEvents((current) => current.filter((event) => event.lead_id !== id));
    return null;
  }

  async function saveCustom(id: string, columnId: string, value: CustomValue) {
    const previous = leads.find((lead) => lead.id === id);
    if (!previous) return;
    setError(null);
    setLeads((current) =>
      current.map((lead) =>
        lead.id === id ? withCustom(lead, columnId, value) : lead,
      ),
    );
    const { data, error } = await saveCustomValue(
      "leads",
      previous,
      columnId,
      value,
    );
    setLeads((current) =>
      current.map((lead) =>
        lead.id !== id ? lead : error ? previous : { ...lead, custom: data },
      ),
    );
    if (error)
      setError(
        `Couldn't save the change to ${previous.name}: ${error.message}`,
      );
  }

  return (
    <ColumnsProvider api={columnsApi} canEdit={isAdmin}>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {subnav}
        <header className="shrink-0">
          <div className="flex items-center justify-between gap-2 px-4 py-[14px]">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="secondary"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation"
                onClick={() => setSidebarOpen(true)}
              >
                <MenuIcon aria-hidden className="size-3.5" />
              </Button>
              <h1 className="truncate">{title}</h1>
              {newCount > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter("new")}
                  className="caption-style bg-muted hover:bg-secondary border-pill shrink-0 cursor-pointer rounded-full border px-2 py-[3px] transition-colors duration-150"
                >
                  {newCount} to review
                </button>
              )}
              {uncheckedIds.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  onClick={() => queueChecks(uncheckedIds)}
                >
                  Check {uncheckedIds.length} with AI
                </Button>
              )}
            </div>
            {canAdd && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setAdding(true)}
              >
                <PlusIcon aria-hidden className="size-3" />
                Add lead
              </Button>
            )}
          </div>

          <div className="border-border flex flex-col gap-2 border-b px-4 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block w-full sm:max-w-[20em]">
              <span className="sr-only">Search leads</span>
              <SearchIcon
                aria-hidden
                className="text-subtle pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2"
              />
              <Input
                type="search"
                placeholder="Search name, email, organisation…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-8"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <span className="caption-style text-subtle">
                {leads.length} {leads.length === 1 ? "enquiry" : "enquiries"}
              </span>
              {view === "board" && (
                <div className="flex shrink-0 items-center gap-2">
                  <Checkbox
                    id="show-dead-leads"
                    checked={showDead}
                    onCheckedChange={(checked) => setShowDead(checked === true)}
                  />
                  <Label
                    htmlFor="show-dead-leads"
                    className="cursor-pointer whitespace-nowrap"
                  >
                    Show dead leads ({deadCount})
                  </Label>
                </div>
              )}
              <div className="flex shrink-0 items-center gap-1 rounded-full">
                {VIEWS.filter(
                  (option) => option.value !== "activity" || board === "leads",
                ).map((option) => (
                  <Button
                    key={option.value}
                    variant={view === option.value ? "muted" : "ghost"}
                    size="sm"
                    aria-pressed={view === option.value}
                    onClick={() => setView(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList className="border-border overflow-x-auto border-b px-4">
              {tabs.map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="shrink-0 whitespace-nowrap"
                >
                  {tab.label} ({filterByStage(searched, tab.value).length})
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </header>

        {(error ?? checkError) && (
          <p
            role="alert"
            className="caption-style text-danger border-border shrink-0 border-b px-4 py-2"
          >
            {error ?? checkError}
          </p>
        )}

        <div
          className={cn(
            "min-h-0 flex-1",
            view === "list" ? "overflow-auto" : "overflow-hidden",
          )}
        >
          {leads.length === 0 ? (
            <EmptyState message={emptyMessage} />
          ) : view === "list" ? (
            <LeadsTable
              leads={visible}
              stages={stages}
              selectedId={selectedId}
              qrCodes={qrCodes}
              onOpen={setSelectedId}
              onUpdate={updateLead}
              onCustomChange={saveCustom}
            />
          ) : view === "board" ? (
            <LeadsBoard
              leads={boardLeads}
              stages={boardStages}
              onOpen={setSelectedId}
              onMove={(id, stage) => updateLead(id, { stage })}
            />
          ) : view === "activity" ? (
            <LeadsActivity leads={visible} stages={stages} />
          ) : (
            <LeadsTimeline
              leads={visible}
              stages={stages}
              events={events}
              onOpen={setSelectedId}
            />
          )}
        </div>

        <LeadDetail
          lead={selected}
          stages={stages}
          stageLabels={stageLabels}
          qrCodes={qrCodes}
          onClose={() => setSelectedId(null)}
          onUpdate={updateLead}
          onDelete={deleteLead}
          onCheck={(id) => queueChecks([id])}
        />
        {canAdd && (
          <NewLeadDialog
            open={adding}
            onOpenChange={setAdding}
            stages={stages}
            onAdd={addLead}
          />
        )}
      </section>
    </ColumnsProvider>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center px-4 py-16">
      <div className="flex max-w-[28em] flex-col gap-2 text-center">
        <p className="lead-style font-medium">No leads yet</p>
        <p className="text-soft">{message}</p>
      </div>
    </div>
  );
}
