import type { Json } from "@/lib/supabase/database.types";

export class AutomationError extends Error {
  retry: boolean;
  outcome: Record<string, Json> | null;
  constructor(
    message: string,
    retry = false,
    outcome: Record<string, Json> | null = null,
  ) {
    super(message);
    this.retry = retry;
    this.outcome = outcome;
  }
}
