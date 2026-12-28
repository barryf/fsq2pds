export type Status = "ontime" | "late" | "delayed" | "cancelled" | "unknown";

export interface Train {
  due: string; // scheduled departure, HH:MM
  expected: string | null; // live departure, HH:MM, when there is one
  status: Status; // "delayed" = late, but with no estimate
  minutesLate: number;
  platform: string | null;
}

export interface Board {
  from: string;
  to: string;
  trains: Train[];
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes from a to b, taking the short way round midnight. */
export function minutesBetween(a: string, b: string): number {
  return ((toMinutes(b) - toMinutes(a) + 720 + 1440) % 1440) - 720;
}

/** Interpret a live board's status text ("On time", "08:27", "Delayed", "Cancelled"). */
export function makeTrain(due: string, text: string, platform: string | null): Train {
  const base = { due, expected: null, minutesLate: 0, platform };
  if (/cancel/i.test(text)) return { ...base, status: "cancelled" };
  const time = text.match(/\b([01]\d|2[0-3]):?([0-5]\d)\b/);
  if (time) {
    const expected = `${time[1]}:${time[2]}`;
    const late = Math.max(0, minutesBetween(due, expected));
    return { ...base, expected, minutesLate: late, status: late > 0 ? "late" : "ontime" };
  }
  if (/on time/i.test(text)) return { ...base, expected: due, status: "ontime" };
  if (/delay/i.test(text)) return { ...base, status: "delayed" };
  // Never guess "on time" from wording we don't recognise.
  return { ...base, status: "unknown" };
}
