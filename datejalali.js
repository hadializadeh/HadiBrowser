'use strict';
// "تبدیل تاریخ به شمسی": finds a Gregorian date in a piece of selected text and converts it to the Persian calendar.
// Returns null when the text has no (unambiguous) date, so nothing is shown and copying works as usual.
const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12
};
const MON = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
const DAYNAME = '(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\\.?,?\\s+)?';
const SEP = '(?:\\s*,\\s*|\\s+)';
const MIN_YEAR = 1583;
const MAX_YEAR = 2999;

function normalize(text) {
  return String(text)
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)) // Persian digits
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)) // Arabic-Indic digits
    .toLowerCase()
    .replace(/\u00a0|\u200c|\u200f|\u200e/g, ' ')
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/g, '$1')
    .replace(/\b(\d{1,2})\s+of\s+/g, '$1 ')
    // a time after the date is ignored: "oct 29, 2026, 3:45 pm", "2026-10-29t10:00:00z"
    .replace(/t\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:z|[+-]\d{2}:?\d{2})?$/, '')
    .replace(/[,\s]*(?:at\s+)?\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?(?:\s*(?:z|utc|gmt))?\s*$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:()[\]"'“”‘’«»-]+|[\s.,;:()[\]"'“”‘’«»-]+$/g, '');
}

function valid(y, m, d) {
  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, m - 1, d, 12));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// -> { y, m, d, assumedYear } | null
function findDate(text, now) {
  const t = normalize(text);
  if (!t || t.length > 90 || !/\d/.test(t)) return null;
  let r;
  // 1) with a year: may sit inside a longer text ("Premiered Oct 29, 2026")
  if ((r = new RegExp(`(?<![\\d/.-])(\\d{4})[/.-](\\d{1,2})[/.-](\\d{1,2})(?![\\d/.-])`).exec(t))) {
    if (valid(+r[1], +r[2], +r[3])) return { y: +r[1], m: +r[2], d: +r[3] };
  }
  if ((r = new RegExp(`\\b${MON}\\s*(\\d{1,2})${SEP}(\\d{4})\\b`).exec(t))) {
    if (valid(+r[3], MONTHS[r[1]], +r[2])) return { y: +r[3], m: MONTHS[r[1]], d: +r[2] };
  }
  if ((r = new RegExp(`\\b(\\d{1,2})\\s*${MON}${SEP}(\\d{4})\\b`).exec(t))) {
    if (valid(+r[3], MONTHS[r[2]], +r[1])) return { y: +r[3], m: MONTHS[r[2]], d: +r[1] };
  }
  if ((r = /(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?![\d/.-])/.exec(t))) {
    const a = +r[1], b = +r[2], y = +r[3];
    // 28/01/2018 or 01/28/2018 is clear; 03/04/2018 could be either, so it is left alone
    if (a > 12 && valid(y, b, a)) return { y, m: b, d: a };
    if (b > 12 && valid(y, a, b)) return { y, m: a, d: b };
    return null;
  }
  // 2) no year: the whole selection must be the date ("AUGUST 17"); the current year is assumed
  let m, d;
  if ((r = new RegExp(`^${DAYNAME}${MON}\\s*(\\d{1,2})$`).exec(t))) {
    m = MONTHS[r[1]];
    d = +r[2];
  } else if ((r = new RegExp(`^${DAYNAME}(\\d{1,2})\\s*${MON}$`).exec(t))) {
    m = MONTHS[r[2]];
    d = +r[1];
  } else {
    return null;
  }
  now = now || new Date();
  let y = now.getFullYear();
  if (!valid(y, m, d)) return null;
  // dates on pages are past dates: if this year's one is still ahead, it belongs to last year
  if (Date.UTC(y, m - 1, d) > Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + 86400000) y -= 1;
  if (!valid(y, m, d)) return null;
  return { y, m, d, assumedYear: true };
}

const LONG = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const WEEKDAY = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', timeZone: 'UTC' });
const PARTS = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toFa = (s) => String(s).replace(/\d/g, (c) => FA_DIGITS[+c]);

function convert(text, now) {
  let f;
  try {
    f = findDate(text, now);
  } catch {
    return null;
  }
  if (!f) return null;
  const date = new Date(Date.UTC(f.y, f.m - 1, f.d, 12));
  const p = {};
  for (const x of PARTS.formatToParts(date)) p[x.type] = x.value;
  const numeric = toFa(`${p.year}/${String(p.month).padStart(2, '0')}/${String(p.day).padStart(2, '0')}`);
  return {
    long: LONG.format(date), // ۸ آبان ۱۴۰۵
    weekday: WEEKDAY.format(date), // پنجشنبه
    numeric, // ۱۴۰۵/۰۸/۰۸
    source: `${f.y}-${String(f.m).padStart(2, '0')}-${String(f.d).padStart(2, '0')}`,
    assumedYear: f.assumedYear ? f.y : 0
  };
}

module.exports = { convert, findDate };
