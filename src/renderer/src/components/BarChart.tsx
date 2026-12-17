import { Link } from "react-router";
import { formatDate, type IsoDay } from "@shared/dates";
import { formatRs, formatRsShort } from "@shared/money";
import { METHOD_SERIES, type DayPoint } from "@shared/report";

/** 1, 2, 2.5, 5 × 10^k: a round top for the scale, so gridlines read as plain numbers. */
function niceMax(v: number) {
  // Amounts are paisa. No sales yet: a Rs 1,000 scale, so the empty chart reads 1k / 500.
  if (v <= 0) return 100_000;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Sales each day, stacked by how the bill was paid (Cash, JazzCash, Bank, Credit).
 * Colours follow the method, never the rank (CSS --s1…--s4, a colour-blind-safe order);
 * the legend carries each method's total, every bar has a tooltip, and the same numbers
 * are in a table for screen readers. The highlighted day (today, or the chosen day) gets
 * an accent marker underneath.
 */
export function BarChart({
  data,
  highlight,
  hrefFor,
  label,
  height = 180,
}: {
  data: DayPoint[];
  highlight?: IsoDay;
  hrefFor?: (d: IsoDay) => string;
  label: string;
  height?: number;
}) {
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const totals = METHOD_SERIES.map((m) => ({
    ...m,
    total: data.reduce((s, d) => s + d.byMethod[m.key], 0),
  }));
  const grid = [1, 0.5];
  return (
    <figure className="m-0 grid gap-3" aria-label={label}>
      <ul
        className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0"
        aria-label="Legend"
      >
        {totals.map((m) => (
          <li key={m.key} className="flex items-center gap-2 text-[13px]">
            <span
              className="size-2.5 rounded-[3px]"
              style={{ background: m.color }}
              aria-hidden
            />
            <span className="text-muted">{m.label}</span>
            <b className="font-semibold">{formatRsShort(m.total)}</b>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
        <div
          className="relative w-12 text-right text-[11px] text-muted"
          style={{ height }}
          aria-hidden
        >
          {grid.map((g) => (
            <span
              key={g}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${(1 - g) * 100}%` }}
            >
              {formatRsShort(max * g).replace("Rs ", "")}
            </span>
          ))}
          <span className="absolute bottom-0 right-0 translate-y-1/2">0</span>
        </div>
        <div className="relative" style={{ height }}>
          {grid.map((g) => (
            <span
              key={g}
              className="absolute inset-x-0 border-t border-dashed border-line"
              style={{ top: `${(1 - g) * 100}%` }}
              aria-hidden
            />
          ))}
          <div
            className="absolute inset-0 flex items-end gap-[2px] border-b border-line-strong"
            aria-hidden={!hrefFor}
          >
            {data.map((d, i) => {
              const on = d.day === highlight;
              const parts = METHOD_SERIES.map((m) => ({
                ...m,
                v: Math.max(0, d.byMethod[m.key]),
              })).filter((p) => p.v > 0);
              const tip = `${formatDate(d.day)}: ${formatRs(Math.max(0, d.value))}, ${d.bills} bill${d.bills === 1 ? "" : "s"}`;
              const edge =
                i < data.length / 2 ? "left-full ml-2" : "right-full mr-2";
              const body = (
                <>
                  <span
                    className="flex w-full flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px] transition-opacity group-hover:opacity-80"
                    style={{ height: `${(Math.max(0, d.value) / max) * 100}%` }}
                  >
                    {parts.map((p) => (
                      <span
                        key={p.key}
                        className="block w-full flex-none"
                        style={{
                          height: `${(p.v / Math.max(1, d.value)) * 100}%`,
                          background: p.color,
                          minHeight: 2,
                        }}
                      />
                    ))}
                  </span>
                  {on ? (
                    <span className="absolute -bottom-2.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-accent" />
                  ) : null}
                  <span
                    className={`pointer-events-none absolute top-0 z-10 hidden min-w-44 rounded-xl border border-line bg-paper p-2.5 text-left text-[12px] shadow-[var(--shadow-pop)] group-hover:block group-focus-visible:block ${edge}`}
                  >
                    <b className="block text-[13px]">{formatDate(d.day)}</b>
                    <span className="block text-muted">
                      {formatRs(Math.max(0, d.value))}, {d.bills} bill
                      {d.bills === 1 ? "" : "s"}
                    </span>
                    {METHOD_SERIES.filter((m) => d.byMethod[m.key]).map((m) => (
                      <span
                        key={m.key}
                        className="mt-1 flex items-center gap-1.5"
                      >
                        <span
                          className="size-2 rounded-[2px]"
                          style={{ background: m.color }}
                        />
                        {m.label}
                        <span className="ml-auto pl-3 font-semibold">
                          {formatRs(d.byMethod[m.key])}
                        </span>
                      </span>
                    ))}
                  </span>
                </>
              );
              const cls = "group relative flex h-full min-w-0 flex-1 items-end";
              return hrefFor ? (
                <Link
                  key={d.day}
                  to={hrefFor(d.day)}
                  className={cls}
                  aria-label={tip}
                  aria-current={on ? "date" : undefined}
                >
                  {body}
                </Link>
              ) : (
                <span key={d.day} className={cls}>
                  {body}
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <div
        className="ml-14 flex justify-between text-[12px] text-muted"
        aria-hidden
      >
        <span>{data[0] ? formatDate(data[0].day) : ""}</span>
        {highlight && highlight !== data.at(-1)?.day && highlight !== data[0]?.day ? (
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-accent" /> {formatDate(highlight)}
          </span>
        ) : null}
        <span className="flex items-center gap-1.5">
          {highlight && highlight === data.at(-1)?.day ? <span className="size-1.5 rounded-full bg-accent" /> : null}
          {data.at(-1) ? formatDate(data.at(-1)!.day) : ""}
        </span>
      </div>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th>Day</th>
              <th>Sold for</th>
              <th>Bills</th>
              {METHOD_SERIES.map((m) => (
                <th key={m.key}>{m.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.day}>
                <td>{formatDate(d.day)}</td>
                <td>{formatRs(d.value)}</td>
                <td>{d.bills}</td>
                {METHOD_SERIES.map((m) => (
                  <td key={m.key}>{formatRs(d.byMethod[m.key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
