const STOPWORDS = new Set(
  "a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those you your i me my we our they them their do does did not no yes so than then there here into onto over under about just also very can could would should will shall may might must have has had".split(
    " ",
  ),
);

export function tokens(text: string): Set<string> {
  const found = text.toLowerCase().match(/[a-z0-9][a-z0-9_.+-]*/g) ?? [];
  return new Set(found.map((t) => t.replace(/[.+-]+$/, "")).filter((t) => t.length > 1 && !STOPWORDS.has(t)));
}

/** Overlap of two rule texts: shared tokens over all tokens. */
export function jaccard(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (x.size === 0 && y.size === 0) return 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared += 1;
  return shared / (x.size + y.size - shared);
}

/** Share of a rule's tokens that appear in a longer text such as a user's correction. */
export function coverage(rule: string, text: string): { ratio: number; shared: number } {
  const want = tokens(rule);
  const have = tokens(text);
  let shared = 0;
  for (const t of want) if (have.has(t)) shared += 1;
  return { ratio: want.size === 0 ? 0 : shared / want.size, shared };
}
