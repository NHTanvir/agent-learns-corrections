import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { RULES_FILE } from "./rules.ts";

/** Nearest folder with a rules file, else the git root, else the start folder. */
export function findRoot(start: string): string {
  const from = resolve(start);
  for (const marker of [RULES_FILE, ".git"]) {
    let dir = from;
    for (;;) {
      if (existsSync(join(dir, marker))) return dir;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return from;
}
