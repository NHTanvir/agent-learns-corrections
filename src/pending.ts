import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, PENDING_FILE } from "./rules.ts";

export const EXPIRY_DAYS = 14;

export interface PendingRule {
  id: string;
  rule: string;
  when: string | null;
  paths: string | null;
  fromPrompt: string;
  proposedAt: string;
}

interface PendingFile {
  next: number;
  items: PendingRule[];
}

function read(root: string): PendingFile {
  const file = join(root, PENDING_FILE);
  if (!existsSync(file)) return { next: 1, items: [] };
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as Partial<PendingFile>;
    return { next: Number(data.next) || 1, items: Array.isArray(data.items) ? data.items : [] };
  } catch {
    return { next: 1, items: [] };
  }
}

/** Pending rules that have not expired. */
export function loadPending(root: string, now = new Date()): { items: PendingRule[]; next: number } {
  const data = read(root);
  const cutoff = now.getTime() - EXPIRY_DAYS * 86_400_000;
  const items = data.items.filter((p) => new Date(p.proposedAt).getTime() >= cutoff);
  const highest = items.reduce((m, p) => Math.max(m, Number(p.id.slice(1))), 0);
  return { items, next: Math.max(data.next, highest + 1) };
}

export function savePending(root: string, items: PendingRule[], next: number): void {
  atomicWrite(join(root, PENDING_FILE), `${JSON.stringify({ next, items }, null, 2)}\n`);
}
