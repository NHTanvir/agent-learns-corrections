import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clean, detect } from "../src/detect.ts";

const rows = readFileSync("tests/fixtures/prompts.txt", "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const tab = line.indexOf("\t");
    return { label: line.slice(0, tab) === "1", text: line.slice(tab + 1).replaceAll("\\n", "\n") };
  });

describe("detect on 186 labelled prompts", () => {
  const results = rows.map((r) => ({ ...r, got: detect(r.text) }));
  const tp = results.filter((r) => r.label && r.got.isCorrection).length;
  const fp = results.filter((r) => !r.label && r.got.isCorrection);
  const fn = results.filter((r) => r.label && !r.got.isCorrection);

  it("precision is at least 90% (false alarms are worse than misses)", () => {
    const precision = tp / (tp + fp.length);
    if (process.env.SHOW)
      console.log({
        tp,
        fp: fp.map((r) => r.text),
        fn: fn.map((r) => r.text),
        precision,
        recall: tp / (tp + fn.length),
      });
    expect(precision).toBeGreaterThanOrEqual(0.9);
  });

  it("recall is at least 60%", () => {
    expect(tp / (tp + fn.length)).toBeGreaterThanOrEqual(0.6);
  });
});

describe("detect ignores pasted code and logs", () => {
  it("strips fenced code, log lines and quotes", () => {
    expect(clean("```\nnever use var\n```\nfix this")).toBe("fix this");
    expect(clean("2026-12-01 10:00:00 ERROR stop using this\nplease help")).toBe("please help");
    expect(clean("> I told you so\nok")).toBe("ok");
    expect(detect("```js\n// stop using var\n```\nConvert it").isCorrection).toBe(false);
    expect(
      detect('Traceback (most recent call last):\n  File "a.py", line 1\nNo, never again').isCorrection,
    ).toBe(true);
  });
  it("one-off scope and questions do not count", () => {
    expect(detect("For this task, don't touch the tests folder.").isCorrection).toBe(false);
    expect(detect("Why did you add the null check?").isCorrection).toBe(false);
  });
});
