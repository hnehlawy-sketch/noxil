/** Minimal 5-field cron (min hour day-of-month month day-of-week): * , - / numbers and JAN-DEC/SUN-SAT names. Local time. */

const DOW_NAMES: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const MONTH_NAMES: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

function parseField(field: string, min: number, max: number, names: Record<string, number> = {}): Set<number> | null {
  const out = new Set<number>();
  const num = (s: string): number | null => {
    const up = s.toUpperCase();
    if (up in names) return names[up]!;
    if (!/^\d+$/.test(s)) return null;
    const v = Number(s);
    return v >= min && v <= max ? v : null;
  };
  for (const part of field.split(",")) {
    const m = /^(.+?)\/(\d+)$/.exec(part);
    const base = m ? m[1]! : part;
    const step = m ? Number(m[2]) : 1;
    if (step < 1) return null;
    let lo: number, hi: number;
    if (base === "*") {
      lo = min; hi = max;
    } else {
      const range = /^([^-]+)-([^-]+)$/.exec(base);
      if (range) {
        const a = num(range[1]!), b = num(range[2]!);
        if (a === null || b === null || a > b) return null;
        lo = a; hi = b;
      } else {
        const v = num(base);
        if (v === null) return null;
        lo = hi = v;
      }
    }
    for (let v = lo; v <= hi; v += step) out.add(v === 7 && max === 6 ? 0 : v); // cron allows 7 = Sunday
  }
  return out.size ? out : null;
}

export function isValidCron(expr: string): boolean {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return false;
  return parseField(f[0]!, 0, 59) !== null && parseField(f[1]!, 0, 23) !== null
    && parseField(f[2]!, 1, 31) !== null && parseField(f[3]!, 1, 12, MONTH_NAMES) !== null
    && parseField(f[4]!, 0, 7, DOW_NAMES) !== null;
}

/** Next fire strictly after `after` (ms epoch), searched minute-by-minute up to 366 days. Null = never/invalid. */
export function nextCronFire(expr: string, after: number): number | null {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const mins = parseField(f[0]!, 0, 59), hours = parseField(f[1]!, 0, 23), doms = parseField(f[2]!, 1, 31),
    months = parseField(f[3]!, 1, 12, MONTH_NAMES), dows = parseField(f[4]!, 0, 7, DOW_NAMES);
  if (!mins || !hours || !doms || !months || !dows) return null;
  const domAny = f[2] === "*", dowAny = f[4] === "*";
  let t = new Date(after);
  t.setSeconds(0, 0);
  t = new Date(t.getTime() + 60_000);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    const mo = t.getMonth() + 1, dom = t.getDate(), dow = t.getDay(), h = t.getHours(), mi = t.getMinutes();
    // Standard cron semantics: when both dom and dow are restricted, either matches.
    const dayMatch = !domAny && !dowAny ? (doms.has(dom) || dows.has(dow)) : doms.has(dom) && dows.has(dow);
    if (months.has(mo) && dayMatch && hours.has(h) && mins.has(mi)) return t.getTime();
    t = new Date(t.getTime() + 60_000);
  }
  return null;
}
