"use client";

import Button from "@/components/_ui/button";
import type { StepKind } from "@/lib/flow-graph";
import { STEP_META, type StepGroup } from "@/lib/flows";
import { cn } from "@/lib/utils";
import { addableKinds, StepTile } from "./flow-ui";

const GROUPS: StepGroup[] = ["Logic", "Board", "Messages"];

export default function StepMenu({
  canAdd,
  onPick,
  className,
}: {
  canAdd: (kind: StepKind) => boolean;
  onPick: (kind: StepKind) => void;
  className?: string;
}) {
  const kinds = addableKinds(canAdd);
  return (
    <div className={cn("flex w-[17em] flex-col gap-2 p-1.5", className)}>
      {GROUPS.map((group) => (
        <div key={group} className="flex flex-col gap-0.5">
          <span className="eyebrow-style text-subtle px-2 pt-1.5 pb-1 text-[10px]">
            {group}
          </span>
          {kinds
            .filter((entry) => entry.meta.group === group)
            .map(({ kind, meta, enabled }) => (
              <Button
                key={kind}
                variant="item"
                size="none"
                disabled={!enabled}
                title={
                  enabled
                    ? meta.blurb
                    : "Only when the flow starts with a file being added."
                }
                onClick={() => onPick(kind)}
                className="items-center gap-2.5 px-2 py-1.5"
              >
                <StepTile kind={kind} tone={STEP_META[kind].tone} size="sm" />
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  {meta.title}
                </span>
              </Button>
            ))}
        </div>
      ))}
    </div>
  );
}
