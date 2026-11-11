const fs = require('fs');
const path = require('path');
const { DATA_FILE } = require('./config');

// ساختار: { "1405-08": { "<userId>": { punish, ticket, playtime, rate, addedBy, updatedAt, applied } } }
let db = {};

function load() {
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    db = {};
  }
}

function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

const DAY = 86400000;

function tehranYMD(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function parseYMD(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return d;
}

// تبدیل تاریخ شمسی به میلادی
function jalaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days =
    -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm;
  for (gm = 0; gm < 13 && gd > sal[gm]; gm++) gd -= sal[gm];
  return [gy, gm, gd];
}

// ورودی تاریخ انعطاف‌پذیر: 2026-11-08 | 08-11-2026 | 2026/11/08 | شمسی 1405/08/17 | ارقام فارسی
function parseDateInput(input) {
  if (!input) return parseYMD(tehranYMD());
  const norm = normalizeDigits(input);
  const m = /^(\d{1,4})-(\d{1,2})-(\d{1,4})$/.exec(norm);
  if (!m) return null;
  let [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (m[1].length !== 4) {
    if (m[3].length !== 4) return null;
    [y, d] = [d, y]; // روز-ماه-سال
  }
  if (y >= 1300 && y < 1700) {
    if (mo < 1 || mo > 12 || d < 1 || d > (mo <= 6 ? 31 : 30)) return null;
    [y, mo, d] = jalaliToGregorian(y, mo, d);
  }
  return parseYMD(`${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}

// تبدیل تاریخ میلادی به شمسی
function gregorianToJalali(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) +
    gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}

const JALALI_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faNum = (v) => String(v).replace(/\d/g, (d) => FA_DIGITS[d]);

function normalizeDigits(input) {
  return String(input)
    .replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x06f0)
    .replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660)
    .replace(/[\u200E\u200F\u2066-\u2069\s]/g, '')
    .replace(/[/.]/g, '-');
}

const monthKey = (jy, jm) => `${jy}-${String(jm).padStart(2, '0')}`;

// کلید ماه = «سال شمسی-ماه شمسی» مثل 1405-08 (آبان ۱۴۰۵).
// ورودی: هر روز دلخواه از اون ماه (میلادی یا شمسی)، یا مستقیم سال/ماه شمسی (1405/08)؛ خالی = ماه جاری
function resolveMonth(input) {
  if (input) {
    const short = /^(\d{4})-(\d{1,2})$/.exec(normalizeDigits(input));
    if (short) {
      const [jy, jm] = [+short[1], +short[2]];
      if (jy >= 1300 && jy < 1700 && jm >= 1 && jm <= 12) return monthKey(jy, jm);
      return null;
    }
  }
  const d = parseDateInput(input);
  if (!d) return null;
  const raw = normalizeDigits(input || '');
  const m = /^(\d{1,4})-(\d{1,2})-(\d{1,4})$/.exec(raw);
  // ورودی شمسی (سال 1300 تا 1700) رو همون‌طور نگه می‌داریم؛ در غیر این‌صورت میلادی به شمسی تبدیل می‌شه
  if (m) {
    const y = m[1].length === 4 ? +m[1] : +m[3];
    if (y >= 1300 && y < 1700) return monthKey(y, +m[2]);
  }
  const [jy, jm] = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return monthKey(jy, jm);
}

// برچسب خوانا، مثلا «ماه آبان ۱۴۰۵»
function monthLabel(key) {
  const [jy, jm] = key.split('-').map(Number);
  return `ماه ${JALALI_MONTHS[jm - 1]} ${faNum(jy)}`;
}

function getRecord(month, userId) {
  return db[month]?.[userId] ?? null;
}

function getMonth(month) {
  return db[month] ?? {};
}

function setRecord(month, userId, record) {
  if (!db[month]) db[month] = {};
  db[month][userId] = record;
  save();
}

function removeRecord(month, userId) {
  if (!db[month]?.[userId]) return null;
  const old = db[month][userId];
  delete db[month][userId];
  if (!Object.keys(db[month]).length) delete db[month];
  save();
  return old;
}

// حذف همه‌ی رکوردهای ارسال‌نشده (بدون applied) برای همه
function clearPending() {
  let count = 0;
  for (const month of Object.keys(db)) {
    for (const [id, rec] of Object.entries(db[month])) {
      if (!rec.applied) {
        delete db[month][id];
        count++;
      }
    }
    if (!Object.keys(db[month]).length) delete db[month];
  }
  save();
  return count;
}

load();

module.exports = { resolveMonth, monthLabel, getRecord, getMonth, setRecord, removeRecord, clearPending };
