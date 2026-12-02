// ============================================================
// Time helpers for the engagement module. Everything that depends on "what time is
// it for this server" (daily posts, quiet hours, daily/weekly/monthly boards) uses the
// server's own IANA timezone (engage_timezone), so "9:00" means 9:00 where the
// alliance lives and boards roll over at that server's midnight.
// ============================================================
const FORMATTERS = new Map();

function fmt(tz) {
  let f = FORMATTERS.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    FORMATTERS.set(tz, f);
  }
  return f;
}

function isValidTimezone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return typeof tz === 'string' && tz.length > 0; } catch { return false; }
}

function parts(date, tz) {
  const o = {};
  for (const p of fmt(tz).formatToParts(date)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o;
}

const pad = n => String(n).padStart(2, '0');

function dayKey(date, tz) { const p = parts(date, tz); return `${p.year}-${pad(p.month)}-${pad(p.day)}`; }
function monthKey(date, tz) { const p = parts(date, tz); return `${p.year}-${pad(p.month)}`; }

/** ISO-8601 week key ("2026-W48") of the server-local date. */
function weekKey(date, tz) {
  const p = parts(date, tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const dayNum = (d.getUTCDay() + 6) % 7;            // Monday = 0
  d.setUTCDate(d.getUTCDate() - dayNum + 3);          // Thursday of this week decides the year
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${pad(week)}`;
}

function minutesOfDay(date, tz) { const p = parts(date, tz); return p.hour * 60 + p.minute; }

const parseHHMM = text => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? h * 60 + mi : null;
};

function offsetMs(date, tz) {
  const p = parts(date, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}

/** UTC milliseconds of a wall-clock time in `tz` (handles DST). */
function zonedToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  const first = guess - offsetMs(new Date(guess), tz);
  return guess - offsetMs(new Date(first), tz);
}

/** The next time HH:MM occurs in `tz` strictly after `afterMs`. */
function nextDailyOccurrence(afterMs, hhmm, tz) {
  const mins = parseHHMM(hhmm);
  if (mins === null) throw new Error(`Bad time: ${hhmm}`);
  const base = parts(new Date(afterMs), tz);
  for (let add = 0; add <= 2; add++) {
    const d = new Date(Date.UTC(base.year, base.month - 1, base.day + add));
    const t = zonedToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(mins / 60), mins % 60, tz);
    if (t > afterMs) return t;
  }
  throw new Error('unreachable');
}

/** True if `date` falls inside the quiet window (which may cross midnight, e.g. 23:00-07:00). */
function isQuiet(date, tz, startHHMM, endHHMM) {
  const s = parseHHMM(startHHMM), e = parseHHMM(endHHMM);
  if (s === null || e === null || s === e) return false;
  const m = minutesOfDay(date, tz);
  return s < e ? (m >= s && m < e) : (m >= s || m < e);
}

/** First moment at or after `ms` that is outside the quiet window. */
function endOfQuiet(ms, tz, startHHMM, endHHMM) {
  if (!isQuiet(new Date(ms), tz, startHHMM, endHHMM)) return ms;
  return nextDailyOccurrence(ms, endHHMM, tz);
}

function previousMonthKey(date, tz) {
  const p = parts(date, tz);
  const y = p.month === 1 ? p.year - 1 : p.year;
  const m = p.month === 1 ? 12 : p.month - 1;
  return `${y}-${pad(m)}`;
}

module.exports = { isValidTimezone, parts, dayKey, weekKey, monthKey, previousMonthKey, minutesOfDay, parseHHMM, zonedToUtc, nextDailyOccurrence, isQuiet, endOfQuiet };
