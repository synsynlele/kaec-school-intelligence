/** Metadata-only manual import receipt. The scope contains only the opaque
 * selected IDs, session or page signature needed to resume the same selection. */
export type ManualSyncKind = "roster" | "family" | "staff";
export type ManualSyncReceipt = {
  runId: string;
  kind: ManualSyncKind;
  scope: Record<string, string | null>;
  after: string | null;
  complete: boolean;
  batches: number;
  processed: number;
  synced: number;
  review: number;
  reviewCode: "NEEDS_REVIEW" | null;
  updatedAt: string;
  replayed?: boolean;
};
export function normaliseSyncSession(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})[ /-]+(?:\d{2})?(\d{2})$/.exec(value.trim());
  return match ? match[1]+"/"+match[2] : null;
}
