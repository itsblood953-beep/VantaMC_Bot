require('dotenv').config();
const path = require('path');

// حداقل شرایط ماهانه‌ی هر رنک (برای نگه داشتن رنک و همچنین رسیدن به اون رنک)
// playtime: ساعت | ticket: تعداد تیکت | rate: کیفیت تیکت از 100 | punish: تعداد پانیشمنت
// هر عددی رو دوست داشتی اینجا تغییر بده.
// gate: شرط ویژه برای ارتقا از اون رنک: { helpStaff: true } = گزینه‌ی «کمک به مدیریت استف‌ها» باید True باشه | { minRate: N } = کیفیت تیکت حداقل N
// final: true = بالاترین رنکی که ارتقای خودکار بهش می‌رسه؛ دارنده‌ش پرفورمنس نداره و بالاتر از اون ارتقایی وجود نداره
// manual: true = رنک بالاتر از سقف؛ پرفورمنس نداره و فقط دستی (توسط مدیریت) داده می‌شه
// skip: true = رنک گذرا؛ ارتقا مستقیم از روش رد می‌شه (Helper ➜ Mod)
const RANKS = [
  { key: 'HELPER',     name: 'Helper',     req: { playtime: 25, ticket: 15, rate: 65, punish: 12 }, jump: true },
  { key: 'SR_HELPER',  name: 'Sr Helper',  req: { playtime: 30, ticket: 20, rate: 70, punish: 15 }, skip: true },
  { key: 'MOD',        name: 'Mod',        req: { playtime: 40, ticket: 40, rate: 75, punish: 30 }, jump: true },
  { key: 'SR_MOD',     name: 'Sr Mod',     req: { playtime: 45, ticket: 50, rate: 78, punish: 38 }, gate: { helpStaff: true } },
  { key: 'ADMIN',      name: 'Admin',      req: { playtime: 55, ticket: 70, rate: 82, punish: 53 } },
  { key: 'SR_ADMIN',   name: 'Sr Admin',   req: { playtime: 60, ticket: 80, rate: 85, punish: 60 }, final: true },
  { key: 'SUPERVISOR', name: 'Supervisor', manual: true },
  { key: 'MANAGER',    name: 'Manager',    manual: true },
  { key: 'DIRECTOR',   name: 'Director',   manual: true },
].map((r) => ({ ...r, roleId: process.env[`ROLE_${r.key}`] }));

// ارتقای ویژه: رنک‌هایی که jump: true دارن، با داشتن staff_help و رد کردن multiplier برابرِ
// حداقل شرایط رنک‌آپ عادی (رنک بعدی)، مستقیم به toKey می‌رن. کیفیت تیکت (از 100) قابل دو برابر شدن نیست؛
// برای اون حداقل کیفیت رنک مقصد لازمه.
const JUMP = { toKey: 'ADMIN', multiplier: 2 };

module.exports = {
  JUMP,
  RANKS,
  TOKEN: process.env.DISCORD_TOKEN,
  CLIENT_ID: process.env.CLIENT_ID,
  GUILD_ID: process.env.GUILD_ID,
  FOOTER_TEXT: process.env.FOOTER_TEXT || 'VantaMC | Staff management',
  FOOTER_ICON_URL:
    process.env.FOOTER_ICON_URL || 'https://s6.uupload.ir/files/img_6023_92ac.png',
  RESTART_USER_ID: process.env.RESTART_USER_ID || '1347206056492929074',
  DATA_FILE: path.join(__dirname, 'data', 'performance.json'),
};
