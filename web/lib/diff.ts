export type DL = { t: "ctx" | "add" | "del"; a?: number; b?: number; text: string };
/** Small LCS line diff for previews in the browser. */
export function diff(before: string, after: string): DL[] {
  const A = before ? before.split("\n") : [], B = after ? after.split("\n") : [];
  if (A.length * B.length > 1_000_000) return [...A.map((text, i) => ({ t: "del" as const, a: i + 1, text })), ...B.map((text, i) => ({ t: "add" as const, b: i + 1, text }))];
  const L = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DL[] = []; let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out.push({ t: "ctx", a: i + 1, b: j + 1, text: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ t: "del", a: i + 1, text: A[i] }); i++; }
    else { out.push({ t: "add", b: j + 1, text: B[j] }); j++; }
  }
  while (i < A.length) { out.push({ t: "del", a: i + 1, text: A[i] }); i++; }
  while (j < B.length) { out.push({ t: "add", b: j + 1, text: B[j] }); j++; }
  return out;
}
/** Collapse long unchanged runs, keeping `ctx` lines around changes. */
export function hunks(lines: DL[], ctx = 3): (DL | { fold: number })[] {
  const keep = lines.map((l, i) => l.t !== "ctx" || lines.slice(Math.max(0, i - ctx), i + ctx + 1).some((x) => x.t !== "ctx"));
  const out: (DL | { fold: number })[] = [];
  let skipped = 0;
  lines.forEach((l, i) => { if (keep[i]) { if (skipped) { out.push({ fold: skipped }); skipped = 0; } out.push(l); } else skipped++; });
  if (skipped) out.push({ fold: skipped });
  return out;
}
