// A meeting's day as a small calendar page (month over the day number), and its time range.
export function DateTile({ at, timeZone }: { at: string; timeZone: string }) {
  const date = new Date(at);
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone }).format(date);
  const day = new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone }).format(date);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(date);
  return (
    <span className="date-tile" aria-hidden="true">
      <span className="date-tile-month">{month}</span>
      <span className="date-tile-day">{day}</span>
      <span className="date-tile-weekday">{weekday}</span>
    </span>
  );
}

export function timeRange(start: string, end: string, timeZone: string) {
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(new Date(start)).find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${time.format(new Date(start))} to ${time.format(new Date(end))} ${zone}`.trim();
}
