import { Link } from "react-router";
import { formatDate, type IsoDay } from "@shared/dates";
import { formatRs } from "@shared/money";
import { shortDate } from "./Kit";

/** One bar a day; each opens that day's report. White on the dark Home card, `plain` on a white card. */
export function Bars({ data, plain, label }: { data: { day: IsoDay; value: number }[]; plain?: boolean; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = Math.ceil(data.length / 8);
  const last = data.length - 1;
  return (
    <div className={`bars ${plain ? "bars-plain" : ""}`} role="group" aria-label={label}>
      {data.map((d, i) => (
        <Link key={d.day} to={`/reports?p=daily&d=${d.day}`} className={i === last ? "is-now" : ""} aria-label={`${formatDate(d.day)}: ${formatRs(d.value)}`}>
          <i style={{ height: `${Math.max(0, (d.value / max) * 78)}%` }} />
          <em>
            {shortDate(d.day)}: {formatRs(d.value)}
          </em>
          <span>{(last - i) % step ? "\u00a0" : data.length > 16 ? shortDate(d.day).split(" ").slice(0, 2).join(" ") : Number(d.day.slice(8))}</span>
        </Link>
      ))}
    </div>
  );
}
