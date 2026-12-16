import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll } from "vitest";
import { type Io, main } from "../src/cli.ts";

const made: string[] = [];
afterAll(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

export function project(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "alc-")));
  made.push(dir);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  return dir;
}

export function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

export const read = (root: string, path: string): string => readFileSync(join(root, path), "utf8");

export async function cli(
  root: string,
  stdin: string,
  ...args: string[]
): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = { out: (t) => out.push(t), err: (t) => err.push(t), cwd: root, readStdin: () => stdin };
  return { code: await main(args, io), out, err };
}

/** Run the built binary like an agent would: JSON on stdin, JSON on stdout. */
export function bin(root: string, stdin: string, ...args: string[]) {
  return spawnSync(process.execPath, [resolve("dist/cli.js"), ...args], {
    cwd: root,
    input: stdin,
    encoding: "utf8",
  });
}

export async function approved(root: string, text: string, ...flags: string[]): Promise<void> {
  const p = await cli(root, "", "propose", text, ...flags);
  const id = /pending (p\d+)/.exec(p.out[0] ?? "")?.[1] as string;
  await cli(root, "", "approve", id);
}
