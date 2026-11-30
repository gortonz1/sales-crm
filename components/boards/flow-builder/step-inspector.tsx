"use client";

import { useRef, type ReactNode } from "react";
import type { Readiness } from "@/app/(app)/boards/automation-actions";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import { Input } from "@/components/_ui/input";
import { Label } from "@/components/_ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  BODY_MAX,
  canExtractInto,
  canSet,
  extractConfig,
  messageConfig,
  setCellConfig,
  SMS_SEGMENT_CHARS,
  SUBJECT_MAX,
  templatePlaceholders,
  TRIGGERS,
  isTrigger,
} from "@/lib/automations";
import {
  asText,
  columnOptions,
  typeLabel,
  type BoardColumn,
} from "@/lib/columns";
import {
  conditionConfig,
  conditionOps,
  ITEM_NAME,
  opLabel,
  opNeedsValue,
  type ConditionOp,
  type StepKind,
} from "@/lib/flow-graph";
import {
  SERVICE_META,
  STEP_META,
  TRIGGER_TONE,
  triggerColumns,
  type TriggerSpec,
} from "@/lib/flows";
import type { Json } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import TrashIcon from "@/public/assets/images/_common/trash.svg";
import { serviceReady, StepTile } from "./flow-ui";

type Config = Record<string, Json>;

const ANY = "__any__";
const FIXED = "__fixed__";
const TEXT_TYPES = new Set(["text", "email", "phone", "link"]);

const textareaClass =
  "border-line-strong bg-secondary text-foreground placeholder:text-subtle focus-visible:border-ring ease-power3-out flex min-h-[9em] w-full min-w-0 rounded-lg border px-3 py-2 text-[14px] leading-[1.45] outline-none transition-[border-color] duration-150";

function Field({
  label,
  htmlFor,
  hint,
  aside,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        {htmlFor ? (
          <Label htmlFor={htmlFor}>{label}</Label>
        ) : (
          <span className="caption-style text-subtle">{label}</span>
        )}
        {aside}
      </div>
      {children}
      {hint && (
        <span className="caption-style text-subtle leading-[1.45]">{hint}</span>
      )}
    </div>
  );
}

function Swatch({ color }: { color?: string }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-[3px]"
      style={{ backgroundColor: color ?? "#6b6b6b" }}
    />
  );
}

function ColumnItem({ column }: { column: BoardColumn }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">{column.label}</span>
      <span className="text-subtle shrink-0 text-[12px]">
        {typeLabel(column.type)}
      </span>
    </span>
  );
}

function LabelSelect({
  column,
  value,
  onChange,
  label,
}: {
  column: BoardColumn;
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue placeholder="Pick a label" />
      </SelectTrigger>
      <SelectContent>
        {columnOptions(column).map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <span className="flex items-center gap-2">
              <Swatch color={option.color} />
              {option.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function useInsert() {
  const fields = useRef(
    new Map<string, HTMLInputElement | HTMLTextAreaElement>(),
  );
  const active = useRef<string | null>(null);
  const register = (key: string) => ({
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => {
      if (element) fields.current.set(key, element);
      else fields.current.delete(key);
    },
    onFocus: () => {
      active.current = key;
    },
  });
  const insert = (
    fallback: string,
    token: string,
    values: Record<string, string>,
    onChange: (key: string, value: string) => void,
  ) => {
    const key =
      active.current && fields.current.has(active.current)
        ? active.current
        : fallback;
    const element = fields.current.get(key);
    const current = values[key] ?? "";
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
    onChange(key, next);
    requestAnimationFrame(() => {
      if (!element) return;
      element.focus();
      const caret = start + token.length;
      element.setSelectionRange(caret, caret);
    });
  };
  return { register, insert };
}

function Placeholders({
  columns,
  onInsert,
}: {
  columns: BoardColumn[];
  onInsert: (token: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="caption-style text-subtle">
        Insert a column. It&apos;s filled in from the item when the flow runs.
      </span>
      <div className="flex flex-wrap gap-1.5">
        {templatePlaceholders(columns).map((label) => (
          <button
            key={label}
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onInsert(`{{${label}}}`)}
            className="caption-style border-line-strong bg-secondary text-soft hover:border-ring hover:text-foreground ease-power3-out inline-flex h-6 max-w-full items-center rounded-full border px-2 text-[12px] transition-[border-color,color] duration-150"
          >
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function TriggerForm({
  trigger,
  columns,
  onChange,
}: {
  trigger: TriggerSpec;
  columns: BoardColumn[];
  onChange: (next: TriggerSpec) => void;
}) {
  const available = TRIGGERS.filter(
    (entry) =>
      entry.value === "item_created" ||
      triggerColumns(entry.value, columns).length > 0,
  );
  const watchable = triggerColumns(trigger.trigger, columns);
  const column =
    watchable.find((entry) => entry.id === trigger.columnId) ?? null;
  return (
    <>
      <Field label="Start the flow when">
        <Select
          value={trigger.trigger}
          onValueChange={(value) => {
            if (!isTrigger(value)) return;
            onChange({
              trigger: value,
              columnId: triggerColumns(value, columns)[0]?.id ?? null,
              status: null,
            });
          }}
        >
          <SelectTrigger aria-label="What starts the flow">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {available.map((entry) => (
              <SelectItem key={entry.value} value={entry.value}>
                {entry.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {trigger.trigger !== "item_created" && (
        <Field
          label={
            trigger.trigger === "file_added" ? "Files column" : "Status column"
          }
        >
          <Select
            value={column?.id ?? undefined}
            onValueChange={(value) =>
              onChange({ ...trigger, columnId: value, status: null })
            }
          >
            <SelectTrigger aria-label="Column to watch">
              <SelectValue placeholder="Pick a column" />
            </SelectTrigger>
            <SelectContent>
              {watchable.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {trigger.trigger === "status_is" && column && (
        <Field label="Changes to">
          <Select
            value={trigger.status ?? ANY}
            onValueChange={(value) =>
              onChange({ ...trigger, status: value === ANY ? null : value })
            }
          >
            <SelectTrigger aria-label="Changes to">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any label</SelectItem>
              {columnOptions(column).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <span className="flex items-center gap-2">
                    <Swatch color={option.color} />
                    {option.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {available.length < TRIGGERS.length && (
        <span className="caption-style text-subtle leading-[1.45]">
          Add a Status or Files column to the board to start flows from them.
        </span>
      )}
    </>
  );
}

function ConditionForm({
  config,
  columns,
  onChange,
}: {
  config: Config;
  columns: BoardColumn[];
  onChange: (next: Config) => void;
}) {
  const condition = conditionConfig(config);
  const column =
    condition.columnId === ITEM_NAME
      ? null
      : (columns.find((entry) => entry.id === condition.columnId) ?? null);
  const ops = conditionOps(column?.type ?? null);
  const op = ops.includes(condition.op) ? condition.op : ops[0];
  const text = asText(condition.value) ?? "";

  return (
    <>
      <Field label="Check">
        <Select
          value={condition.columnId ?? undefined}
          onValueChange={(value) => {
            const next =
              value === ITEM_NAME
                ? null
                : columns.find((entry) => entry.id === value);
            onChange({
              column_id: value,
              op: conditionOps(next?.type ?? null)[0],
              value: null,
            });
          }}
        >
          <SelectTrigger aria-label="Column to check">
            <SelectValue placeholder="Pick a column" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ITEM_NAME}>
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate">Item name</span>
                <span className="text-subtle shrink-0 text-[12px]">Name</span>
              </span>
            </SelectItem>
            {columns.map((entry) => (
              <SelectItem key={entry.id} value={entry.id}>
                <ColumnItem column={entry} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Condition">
        <Select
          value={op}
          onValueChange={(value) =>
            onChange({ ...config, op: value as ConditionOp })
          }
        >
          <SelectTrigger aria-label="How to compare">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ops.map((entry) => (
              <SelectItem key={entry} value={entry}>
                {opLabel(entry)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {opNeedsValue(op) &&
        (column &&
        (column.type === "status" || column.type === "recruitment") ? (
          <Field label="Label">
            <LabelSelect
              column={column}
              label="Label to compare with"
              value={text}
              onChange={(value) => onChange({ ...config, op, value })}
            />
          </Field>
        ) : column?.type === "number" ? (
          <Field label="Number" htmlFor="flow-condition-value">
            <Input
              id="flow-condition-value"
              type="number"
              step="any"
              value={text}
              onChange={(event) => {
                const n = Number(event.target.value);
                onChange({
                  ...config,
                  op,
                  value:
                    event.target.value.trim() !== "" && Number.isFinite(n)
                      ? n
                      : null,
                });
              }}
            />
          </Field>
        ) : column?.type === "date" ? (
          <Field label="Compared with">
            <Select
              value={condition.dateMode}
              onValueChange={(value) =>
                onChange({
                  ...config,
                  op,
                  date_mode: value === "today" ? "today" : "date",
                })
              }
            >
              <SelectTrigger aria-label="Compare with">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date">A date</SelectItem>
                <SelectItem value="today">Today, plus or minus days</SelectItem>
              </SelectContent>
            </Select>
            {condition.dateMode === "today" ? (
              <Input
                aria-label="Days from today"
                type="number"
                step={1}
                value={String(condition.offsetDays)}
                onChange={(event) =>
                  onChange({
                    ...config,
                    op,
                    date_mode: "today",
                    offset_days: Math.trunc(Number(event.target.value)) || 0,
                  })
                }
              />
            ) : (
              <Input
                aria-label="Date"
                type="date"
                value={text}
                onChange={(event) =>
                  onChange({ ...config, op, value: event.target.value || null })
                }
              />
            )}
          </Field>
        ) : (
          <Field
            label="Text"
            htmlFor="flow-condition-value"
            hint="Not case-sensitive."
          >
            <Input
              id="flow-condition-value"
              autoComplete="off"
              value={text}
              onChange={(event) =>
                onChange({ ...config, op, value: event.target.value })
              }
            />
          </Field>
        ))}
      <span className="caption-style text-subtle leading-[1.45]">
        Items that match go down{" "}
        <span className="text-(--tag-green-text)">Yes</span>, everything else
        goes down <span className="text-(--tag-red-text)">No</span>. Either path
        can be left empty.
      </span>
    </>
  );
}

function SetCellForm({
  config,
  columns,
  trigger,
  onChange,
}: {
  config: Config;
  columns: BoardColumn[];
  trigger: TriggerSpec;
  onChange: (next: Config) => void;
}) {
  const { columnId, mode, value, offsetDays } = setCellConfig({ config });
  const settable = columns.filter(
    (column) => canSet(column) && column.id !== trigger.columnId,
  );
  const column = settable.find((entry) => entry.id === columnId) ?? null;
  const effective =
    mode === "today" && column?.type !== "date" ? "value" : mode;
  const text = asText(value) ?? "";
  const { register, insert } = useInsert();

  return (
    <>
      <Field label="Column">
        <Select
          value={column?.id ?? undefined}
          onValueChange={(next) =>
            onChange({
              column_id: next,
              mode: "value",
              value:
                settable.find((entry) => entry.id === next)?.type === "checkbox"
                  ? true
                  : null,
            })
          }
        >
          <SelectTrigger aria-label="Column to set">
            <SelectValue placeholder="Pick a column" />
          </SelectTrigger>
          <SelectContent>
            {settable.map((entry) => (
              <SelectItem key={entry.id} value={entry.id}>
                <ColumnItem column={entry} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {column && (
        <Field label="Set it">
          <Select
            value={effective}
            onValueChange={(next) => onChange({ ...config, mode: next })}
          >
            <SelectTrigger aria-label="How to set it">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="value">
                {column.type === "checkbox" ? "Tick it" : "To a value"}
              </SelectItem>
              {column.type === "date" && (
                <SelectItem value="today">To today, plus days</SelectItem>
              )}
              <SelectItem value="clear">
                {column.type === "checkbox" ? "Untick it" : "Clear it"}
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
      {column && effective === "today" && (
        <Field
          label="Days from today"
          htmlFor="flow-set-offset"
          hint="Use a minus number for days ago."
        >
          <Input
            id="flow-set-offset"
            type="number"
            step={1}
            value={String(offsetDays)}
            onChange={(event) =>
              onChange({
                ...config,
                mode: "today",
                offset_days: Math.trunc(Number(event.target.value)) || 0,
              })
            }
          />
        </Field>
      )}
      {column && effective === "value" && column.type === "status" && (
        <Field label="Label">
          <LabelSelect
            column={column}
            label="Label to set"
            value={text}
            onChange={(next) =>
              onChange({ ...config, mode: "value", value: next })
            }
          />
        </Field>
      )}
      {column && effective === "value" && column.type === "number" && (
        <Field label="Number" htmlFor="flow-set-value">
          <Input
            id="flow-set-value"
            type="number"
            step="any"
            value={text}
            onChange={(event) => {
              const n = Number(event.target.value);
              onChange({
                ...config,
                mode: "value",
                value:
                  event.target.value.trim() !== "" && Number.isFinite(n)
                    ? n
                    : null,
              });
            }}
          />
        </Field>
      )}
      {column && effective === "value" && column.type === "date" && (
        <Field label="Date" htmlFor="flow-set-value">
          <Input
            id="flow-set-value"
            type="date"
            value={text}
            onChange={(event) =>
              onChange({
                ...config,
                mode: "value",
                value: event.target.value || null,
              })
            }
          />
        </Field>
      )}
      {column && effective === "value" && TEXT_TYPES.has(column.type) && (
        <>
          <Field label="Value" htmlFor="flow-set-value">
            <Input
              id="flow-set-value"
              autoComplete="off"
              placeholder="Value, or {{Column name}}"
              value={text}
              onChange={(event) =>
                onChange({
                  ...config,
                  mode: "value",
                  value: event.target.value,
                })
              }
              {...register("value")}
            />
          </Field>
          <Placeholders
            columns={columns}
            onInsert={(token) =>
              insert("value", token, { value: text }, (_key, next) =>
                onChange({ ...config, mode: "value", value: next }),
              )
            }
          />
        </>
      )}
      {settable.length === 0 && (
        <span className="caption-style text-subtle leading-[1.45]">
          There are no other columns to set. Add one from Columns on the board.
        </span>
      )}
    </>
  );
}

function ExtractForm({
  config,
  columns,
  trigger,
  onChange,
}: {
  config: Config;
  columns: BoardColumn[];
  trigger: TriggerSpec;
  onChange: (next: Config) => void;
}) {
  const { fields, overwrite } = extractConfig({ config });
  const targets = columns.filter(
    (column) => canExtractInto(column) && column.id !== trigger.columnId,
  );
  const fileColumn = columns.find((column) => column.id === trigger.columnId);
  return (
    <>
      <Field
        label="Columns to fill"
        hint={
          fileColumn
            ? `Claude reads the file added to ${fileColumn.label} and fills these in. PDFs, images, Word and text files work.`
            : undefined
        }
        aside={
          targets.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                onChange({
                  ...config,
                  fields:
                    fields.length === targets.length
                      ? []
                      : targets.map((column) => column.id),
                })
              }
            >
              {fields.length === targets.length ? "Clear all" : "Tick all"}
            </Button>
          )
        }
      >
        {targets.length === 0 ? (
          <span className="caption-style text-subtle leading-[1.45]">
            There are no text, number, date, status, checkbox, email, phone or
            link columns yet.
          </span>
        ) : (
          <ul className="flex flex-col gap-2">
            {targets.map((column) => {
              const id = `flow-extract-${column.id}`;
              return (
                <li key={column.id} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={fields.includes(column.id)}
                    onCheckedChange={(state) =>
                      onChange({
                        ...config,
                        fields:
                          state === true
                            ? [...fields, column.id]
                            : fields.filter((entry) => entry !== column.id),
                      })
                    }
                  />
                  <Label
                    htmlFor={id}
                    className="text-foreground flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-[13px]"
                  >
                    <span className="truncate">{column.label}</span>
                    <span className="text-subtle shrink-0 text-[12px]">
                      {typeLabel(column.type)}
                    </span>
                  </Label>
                </li>
              );
            })}
          </ul>
        )}
      </Field>
      <div className="flex items-center gap-2">
        <Checkbox
          id="flow-extract-overwrite"
          checked={overwrite}
          onCheckedChange={(state) =>
            onChange({ ...config, overwrite: state === true })
          }
        />
        <Label
          htmlFor="flow-extract-overwrite"
          className="text-foreground cursor-pointer text-[13px]"
        >
          Overwrite cells that already have a value
        </Label>
      </div>
    </>
  );
}

function MessageForm({
  kind,
  config,
  columns,
  onChange,
}: {
  kind: "send_email" | "send_sms";
  config: Config;
  columns: BoardColumn[];
  onChange: (next: Config) => void;
}) {
  const email = kind === "send_email";
  const { to, subject, body } = messageConfig({ config });
  const recipients = columns.filter(
    (column) => column.type === (email ? "email" : "phone"),
  );
  const { register, insert } = useInsert();
  const values = { subject, body };
  const setText = (key: string, value: string) =>
    onChange({ ...config, [key]: value });
  const segments = Math.max(1, Math.ceil(body.length / SMS_SEGMENT_CHARS));

  return (
    <>
      <Field
        label="To"
        hint={
          recipients.length === 0
            ? `Add ${email ? "an Email" : "a Phone"} column to send to each item's own ${email ? "address" : "number"}.`
            : email
              ? undefined
              : "UK numbers written as 07… are sent as +447…."
        }
      >
        <Select
          value={to?.kind === "column" ? to.columnId : FIXED}
          onValueChange={(value) =>
            onChange({
              ...config,
              to:
                value === FIXED
                  ? { kind: "fixed", value: "" }
                  : { kind: "column", column_id: value },
            })
          }
        >
          <SelectTrigger aria-label="Recipient">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {recipients.map((column) => (
              <SelectItem key={column.id} value={column.id}>
                The item&apos;s {column.label}
              </SelectItem>
            ))}
            <SelectItem value={FIXED}>
              {email ? "An address I enter" : "A number I enter"}
            </SelectItem>
          </SelectContent>
        </Select>
        {to?.kind === "fixed" && (
          <Input
            aria-label={email ? "Email address" : "Phone number"}
            type={email ? "email" : "tel"}
            autoComplete="off"
            placeholder={email ? "name@example.com" : "07700 900123"}
            value={to.value}
            onChange={(event) =>
              onChange({
                ...config,
                to: { kind: "fixed", value: event.target.value },
              })
            }
          />
        )}
      </Field>
      {email && (
        <Field label="Subject" htmlFor="flow-message-subject">
          <Input
            id="flow-message-subject"
            autoComplete="off"
            maxLength={SUBJECT_MAX}
            placeholder="Your application, {{Item}}"
            value={subject}
            onChange={(event) => setText("subject", event.target.value)}
            {...register("subject")}
          />
        </Field>
      )}
      <Field
        label="Message"
        htmlFor="flow-message-body"
        aside={
          !email && (
            <span className="caption-style text-subtle">
              {body.length} characters · {segments}{" "}
              {segments === 1 ? "text" : "texts"}
            </span>
          )
        }
      >
        <textarea
          id="flow-message-body"
          maxLength={BODY_MAX}
          placeholder={
            email
              ? "Hi {{First name}},\n\nThanks for applying…"
              : "Hi {{First name}}, thanks for applying to {{Board}}…"
          }
          value={body}
          onChange={(event) => setText("body", event.target.value)}
          className={textareaClass}
          {...register("body")}
        />
      </Field>
      <Placeholders
        columns={columns}
        onInsert={(token) => insert("body", token, values, setText)}
      />
    </>
  );
}

export function TriggerInspector({
  trigger,
  columns,
  onChange,
  issue,
}: {
  trigger: TriggerSpec;
  columns: BoardColumn[];
  onChange: (next: TriggerSpec) => void;
  issue: string | null;
}) {
  return (
    <InspectorShell
      tile={<StepTile kind="trigger" tone={TRIGGER_TONE} />}
      eyebrow="When"
      title="Trigger"
      blurb="What on this board starts the flow. Every flow has exactly one."
      issue={issue}
    >
      <TriggerForm trigger={trigger} columns={columns} onChange={onChange} />
    </InspectorShell>
  );
}

export function StepInspector({
  kind,
  config,
  columns,
  trigger,
  ready,
  issue,
  onChange,
  onDelete,
}: {
  kind: StepKind;
  config: Config;
  columns: BoardColumn[];
  trigger: TriggerSpec;
  ready: Readiness | null;
  issue: string | null;
  onChange: (next: Config) => void;
  onDelete: () => void;
}) {
  const meta = STEP_META[kind];
  const service = meta.service;
  return (
    <InspectorShell
      tile={<StepTile kind={kind} tone={meta.tone} />}
      eyebrow={meta.group}
      title={meta.title}
      blurb={meta.blurb}
      issue={issue}
      warning={
        service && !serviceReady(ready, service)
          ? `${SERVICE_META[service].name} isn't set up yet. ${SERVICE_META[service].setup} You can still save the flow; this step fails until then.`
          : null
      }
      footer={
        <Button
          variant="ghost"
          size="sm"
          onClick={onDelete}
          className="text-danger hover:text-danger self-start"
        >
          <TrashIcon aria-hidden className="size-3.5" />
          Delete step
        </Button>
      }
    >
      {kind === "condition" ? (
        <ConditionForm config={config} columns={columns} onChange={onChange} />
      ) : kind === "set_cell" ? (
        <SetCellForm
          config={config}
          columns={columns}
          trigger={trigger}
          onChange={onChange}
        />
      ) : kind === "ai_extract" ? (
        <ExtractForm
          config={config}
          columns={columns}
          trigger={trigger}
          onChange={onChange}
        />
      ) : (
        <MessageForm
          kind={kind}
          config={config}
          columns={columns}
          onChange={onChange}
        />
      )}
    </InspectorShell>
  );
}

function InspectorShell({
  tile,
  eyebrow,
  title,
  blurb,
  issue,
  warning,
  footer,
  children,
}: {
  tile: ReactNode;
  eyebrow: string;
  title: string;
  blurb: string;
  issue: string | null;
  warning?: string | null;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <div className="border-line-strong flex items-start gap-3 border-b p-4">
        {tile}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
          <span className="eyebrow-style text-subtle text-[10px]">
            {eyebrow}
          </span>
          <h2 className="truncate">{title}</h2>
          <span className="caption-style text-soft leading-[1.4]">{blurb}</span>
        </div>
      </div>
      {(issue || warning) && (
        <div className="border-line-strong flex flex-col gap-1.5 border-b px-4 py-3">
          {issue && (
            <span
              role="status"
              className="caption-style text-warning leading-[1.4]"
            >
              {issue}
            </span>
          )}
          {warning && (
            <span className="caption-style text-warning leading-[1.4]">
              {warning}
            </span>
          )}
        </div>
      )}
      <div className={cn("flex flex-col gap-4 p-4")}>{children}</div>
      {footer && (
        <div className="border-line-strong flex border-t px-4 py-3">
          {footer}
        </div>
      )}
    </div>
  );
}
