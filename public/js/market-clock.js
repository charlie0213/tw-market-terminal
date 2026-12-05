const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const formatters = Object.fromEntries(["Asia/Taipei", "America/New_York"].map(zone => [
  zone, new Intl.DateTimeFormat("en-US", {timeZone:zone, year:"numeric", month:"2-digit",
    day:"2-digit", weekday:"short", hour:"2-digit", minute:"2-digit", hourCycle:"h23"})
]));

// NYSE published session calendar, 2026–2028. Taiwan: TWSE and TAIFEX calendars, 2026–2027.
const nyClosed = new Set([
  "2026-01-01","2026-01-19","2026-02-16","2026-04-03","2026-05-25","2026-06-19","2026-07-03","2026-09-07","2026-11-26","2026-12-25",
  "2027-01-01","2027-01-18","2027-02-15","2027-03-26","2027-05-31","2027-06-18","2027-07-05","2027-09-06","2027-11-25","2027-12-24",
  "2028-01-17","2028-02-21","2028-04-14","2028-05-29","2028-06-19","2028-07-04","2028-09-04","2028-11-23","2028-12-25"
]);
const nyEarly = new Set(["2026-11-27","2026-12-24","2027-11-26","2028-07-03","2028-11-24"]);
const taiwanClosed = new Set([
  "2026-01-01","2026-02-12","2026-02-13","2026-02-16","2026-02-17","2026-02-18","2026-02-19","2026-02-20","2026-02-27",
  "2026-04-03","2026-04-06","2026-05-01","2026-06-19","2026-07-10","2026-09-25","2026-09-28","2026-10-09","2026-10-23","2026-10-26","2026-12-25",
  "2027-01-01","2027-02-02","2027-02-03","2027-02-04","2027-02-05","2027-02-08","2027-02-09","2027-02-10","2027-03-01",
  "2027-04-05","2027-04-06","2027-04-30","2027-06-09","2027-09-15","2027-09-28","2027-10-11","2027-10-25","2027-12-24","2027-12-31"
]);
function clock(time, zone) {
  const date = new Date(time);
  if (!Number.isFinite(date.getTime())) return {weekday:0, minute:-1, day:""};
  const p = Object.fromEntries(formatters[zone].formatToParts(date).map(({type,value}) => [type,value]));
  return {weekday:weekdays.indexOf(p.weekday), minute:Number(p.hour)*60+Number(p.minute), day:`${p.year}-${p.month}-${p.day}`};
}
const weekdaysOnly = d => d.weekday >= 1 && d.weekday <= 5;
const taiwanTradingDay = d => weekdaysOnly(d) && !taiwanClosed.has(d.day);

export function isTaipeiTwMarketOpen(time = Date.now()) {
  const d = clock(time,"Asia/Taipei");
  return taiwanTradingDay(d) && d.minute >= 540 && d.minute < 810;
}
export function isTaipeiUsMarketOpen(time = Date.now()) {
  const d = clock(time,"America/New_York");
  return weekdaysOnly(d) && !nyClosed.has(d.day) && d.minute >= 570 && d.minute < (nyEarly.has(d.day) ? 780 : 960);
}
export function isLatestUsSessionQuote(quoteMs, nowMs) {
  if (!Number.isFinite(quoteMs) || !Number.isFinite(nowMs) || quoteMs > nowMs) return false;
  const quote = clock(quoteMs, "America/New_York");
  const today = clock(nowMs, "America/New_York");
  if (!weekdaysOnly(quote) || nyClosed.has(quote.day) || quote.minute < 570) return false;
  if (weekdaysOnly(today) && !nyClosed.has(today.day) && today.minute >= 570) {
    return quote.day === today.day;
  }
  const midnightUtc = Date.parse(`${today.day}T12:00:00Z`);
  for (let days = 1; days <= 14; days++) {
    const previous = clock(midnightUtc - days * 86_400_000, "America/New_York");
    if (weekdaysOnly(previous) && !nyClosed.has(previous.day)) {
      return quote.day === previous.day && quote.minute >= (nyEarly.has(previous.day) ? 779 : 959);
    }
  }
  return false;
}
export function isTaipeiFuturesMarketOpen(time = Date.now()) {
  const d = clock(time,"Asia/Taipei");
  if (d.minute >= 0 && d.minute < 300) {
    return taiwanTradingDay(clock(new Date(time).getTime() - 86_400_000,"Asia/Taipei"));
  }
  return taiwanTradingDay(d) && ((d.minute >= 525 && d.minute < 825) || d.minute >= 900);
}
