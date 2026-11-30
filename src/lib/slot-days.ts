// Open start times grouped by day in one timezone, for the booking calendar.
export type SlotDay = { key: string; label: string; slots: { value: string; label: string }[] };

export function groupSlots(slots: string[], timeZone: string): SlotDay[] {
  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone });
  const key = new Intl.DateTimeFormat("en-CA", { timeZone });
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const days = new Map<string, SlotDay>();
  for (const slot of slots) {
    const date = new Date(slot);
    const k = key.format(date);
    const entry = days.get(k) ?? { key: k, label: day.format(date), slots: [] };
    entry.slots.push({ value: slot, label: time.format(date) });
    days.set(k, entry);
  }
  return [...days.values()];
}

export function todayIn(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

export function zoneLongName(timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}
