require('dotenv').config();
const path = require('path');

// حداقل شرایط هر رنک (برای نگه داشتن رنک و همچنین رسیدن به اون رنک)
// عددهای پایین «هفتگی» هستن و خودکار با MONTH_MULTIPLIER (پیش‌فرض ۴ هفته) به ماهانه تبدیل می‌شن.
// کیفیت تیکت (rate) از 100 هست و ضرب نمی‌شه. اگر عدد دقیق ماهانه می‌خوای، MONTH_MULTIPLIER رو تغییر بده.
// playtime: ساعت | ticket: تعداد تیکت | rate: کیفیت تیکت از 100 | punish: تعداد پانیشمنت
// هر عددی رو دوست داشتی اینجا تغییر بده.
// gate: شرط ویژه برای ارتقا از اون رنک: { helpStaff: true } = گزینه‌ی «کمک به مدیریت استف‌ها» باید True باشه | { minRate: N } = کیفیت تیکت حداقل N
// skip: true = رنک گذرا؛ ارتقا مستقیم از روش رد می‌شه (Helper ➜ Jr Mod)
const MONTH_MULTIPLIER = Number(process.env.MONTH_MULTIPLIER) || 4;
const monthly = (req) => ({
  playtime: Math.round(req.playtime * MONTH_MULTIPLIER * 10) / 10,
  ticket: Math.round(req.ticket * MONTH_MULTIPLIER),
  punish: Math.round(req.punish * MONTH_MULTIPLIER),
  rate: req.rate,
});

const RANKS = [
  { key: 'JR_HELPER',  name: 'Jr Helper',  req: { playtime: 5, ticket: 3, rate: 60, punish: 3 } },
  { key: 'HELPER',     name: 'Helper',     req: { playtime: 7, ticket: 4, rate: 65, punish: 3 }, jump: true },
  { key: 'SR_HELPER',  name: 'Sr Helper',  req: { playtime: 8, ticket: 5, rate: 70, punish: 5 }, skip: true },
  { key: 'JR_MOD',     name: 'Jr Mod',     req: { playtime: 9, ticket: 8, rate: 72, punish: 6 } },
  { key: 'MOD',        name: 'Mod',        req: { playtime: 10, ticket: 10, rate: 75, punish: 8 }, jump: true },
  { key: 'SR_MOD',     name: 'Sr Mod',     req: { playtime: 12, ticket: 13, rate: 78, punish: 11 }, gate: { helpStaff: true } },
  { key: 'JR_ADMIN',   name: 'Jr Admin',   req: { playtime: 13, ticket: 15, rate: 80, punish: 12 } },
  { key: 'ADMIN',      name: 'Admin',      req: { playtime: 14, ticket: 18, rate: 82, punish: 14 } },
  { key: 'SR_ADMIN',   name: 'Sr Admin',   req: { playtime: 15, ticket: 20, rate: 85, punish: 15 }, gate: { minRate: 95 } },
  { key: 'HEAD_ADMIN', name: 'Head Admin', req: { playtime: 26, ticket: 35, rate: 90, punish: 27 } },
  { key: 'SUPERVISOR', name: 'Supervisor', req: { playtime: 27, ticket: 38, rate: 92, punish: 30 } },
  { key: 'MANAGER',    name: 'Manager',    req: { playtime: 45, ticket: 70, rate: 96, punish: 53 } },
  { key: 'DIRECTOR',   name: 'Director',   req: { playtime: 55, ticket: 100, rate: 98, punish: 75 } },
].map((r) => ({ ...r, req: monthly(r.req), roleId: process.env[`ROLE_${r.key}`] }));

// ارتقای ویژه: رنک‌هایی که jump: true دارن، با داشتن staff_help و رد کردن multiplier برابرِ
// حداقل شرایط رنک‌آپ عادی (رنک بعدی)، مستقیم به toKey می‌رن. کیفیت تیکت (از 100) قابل دو برابر شدن نیست؛
// برای اون حداقل کیفیت رنک مقصد لازمه.
const JUMP = { toKey: 'JR_ADMIN', multiplier: 2 };

// ---- مرخصی (Vacation) ----
const VACATION = {
  roleId: process.env.ROLE_VACATION,
  channelId: process.env.VACATION_CHANNEL_ID || null, // اگر خالی باشه چنلی با اسم vacation-request پیدا می‌شه
  channelName: 'vacation-request',
  maxDays: Number(process.env.VACATION_MAX_DAYS) || 14,
  file: path.join(__dirname, 'data', 'vacations.json'),
};

module.exports = {
  VACATION,
  JUMP,
  MONTH_MULTIPLIER,
  RANKS,
  TOKEN: process.env.DISCORD_TOKEN,
  CLIENT_ID: process.env.CLIENT_ID,
  GUILD_ID: process.env.GUILD_ID,
  FOOTER_TEXT: process.env.FOOTER_TEXT || 'VantaMC | Staff management',
  FOOTER_ICON_URL:
    process.env.FOOTER_ICON_URL || 'https://s6.uupload.ir/files/img_6023_92ac.png',
  RESTART_USER_ID: process.env.RESTART_USER_ID || '1347206056492929074',
  DATA_FILE: path.join(__dirname, 'data', 'performance-monthly.json'),
};
