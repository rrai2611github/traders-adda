import type { PnCounts } from "@/lib/screen/prosCons";

/** "+13 ▮▮▮▮▮▮▮▯ −1": positives and negatives as one thin bar. The rule-by-rule list is in the stock drawer. */
export function PnBar({ pn, symbol }: { pn?: PnCounts | null; symbol: string }) {
  if (pn == null) return <span className="text-muted" title="Too little daily history to grade">Too new</span>;
  const total = pn.p + pn.n;
  const label = `${symbol}: ${pn.p} positive${pn.p === 1 ? "" : "s"}, ${pn.n} negative${pn.n === 1 ? "" : "s"}, tilt ${pn.tilt > 0 ? "+" : ""}${pn.tilt}`;
  return (
    <span className="inline-flex items-center gap-1.5 font-mono" role="img" aria-label={label} title={label}>
      <b className="text-emerald-700">+{pn.p}</b>
      <span className="flex h-1.5 w-16 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        {total > 0 && <><i className="bg-emerald-500" style={{ flex: pn.p }} /><i className="bg-rose-500" style={{ flex: pn.n }} /></>}
      </span>
      <b className="text-rose-700">−{pn.n}</b>
    </span>
  );
}
