// ابزار ساخت پیام‌ها با Components V2 (فقط برای سیستم مرخصی؛ بقیه‌ی بات با Embed و فایل ui.js)
// ابزار ساخت پیام‌های Components V2 (Container / Section / TextDisplay / Separator / Thumbnail)
// نکته: توی پیام V2 نه content داریم نه embeds؛ همه‌چیز از کامپوننت‌هاست.
const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SectionBuilder,
  ThumbnailBuilder,
  MessageFlags,
} = require('discord.js');
const { FOOTER_TEXT, FOOTER_ICON_URL } = require('./config');

const V2 = MessageFlags.IsComponentsV2;
const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PING = { parse: [] };

// محدودیت‌های دیسکورد برای هر پیام V2: حداکثر ۴۰ کامپوننت (با تو در تو) و حدود ۴۰۰۰ کاراکتر متن.
// برای اطمینان کمی کمتر در نظر گرفته می‌شن.
const MAX_TEXT = 3500; // سقف هر TextDisplay
const MAX_MSG_TEXT = 3600; // سقف کل متن یک پیام
const MAX_MSG_COMPONENTS = 38;

// هر Card یک Container هست که طول متن (len) و تعداد کامپوننت‌هاش (count) رو هم نگه می‌داره
class Card {
  constructor(color) {
    this.c = new ContainerBuilder();
    if (color != null) this.c.setAccentColor(color);
    this.len = 0;
    this.count = 1;
  }

  text(t) {
    const s = String(t ?? '').slice(0, MAX_TEXT);
    if (!s.trim()) return this;
    this.c.addTextDisplayComponents(new TextDisplayBuilder().setContent(s));
    this.len += s.length;
    this.count += 1;
    return this;
  }

  // عنوان کارت؛ اگر thumbUrl بدی عکس کوچک سمت کناری میاد
  head(t, thumbUrl) {
    if (!thumbUrl) return this.text(t);
    const s = String(t).slice(0, MAX_TEXT);
    this.c.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(s))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbUrl))
    );
    this.len += s.length;
    this.count += 3; // Section + TextDisplay + Thumbnail
    return this;
  }

  sep() {
    this.c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    this.count += 1;
    return this;
  }

  // فیلدهای کوتاه: هر کدوم یک خط «**نام:** مقدار»
  fields(list) {
    return this.text(list.filter(Boolean).map(([n, v]) => `**${n}:** ${v}`).join('\n'));
  }

  // فیلد بلند: عنوان بولد و متن زیرش
  block(name, value) {
    return this.text(`**${name}**\n${value}`);
  }

  // اکشن‌رو (دکمه‌ها) داخل کارت
  row(actionRow, buttons) {
    this.c.addActionRowComponents(actionRow);
    this.count += 1 + buttons;
    return this;
  }

  footer() {
    return this.sep().text(`-# ${FOOTER_TEXT}`);
  }
}

// متن ساده‌ی بدون کارت (مثلا هدر @everyone)
function plain(content) {
  return { c: new TextDisplayBuilder().setContent(content), len: content.length, count: 1 };
}

// کارت پیام کوتاه: عنوان + متن
function note(color, title, body) {
  const c = new Card(color).text(`## ${title}`);
  if (body) c.text(body);
  return c;
}

const unwrap = (cards) => cards.map((c) => c.c);

// payload ارسال/پاسخ
function msg(cards, { ephemeral = false, allowedMentions = NO_PING } = {}) {
  return { components: unwrap(cards), flags: V2 | (ephemeral ? EPHEMERAL : 0), allowedMentions };
}

// payload ویرایش (editReply / message.edit)
function edit(cards, allowedMentions = NO_PING) {
  return { components: unwrap(cards), flags: V2, allowedMentions };
}

// تقسیم کارت‌ها به پیام‌هایی که توی محدودیت‌ها بمونن
function chunk(cards, { startLen = 0, startCount = 0 } = {}) {
  const out = [];
  let cur = [];
  let len = startLen;
  let count = startCount;
  for (const c of cards) {
    if (cur.length && (len + c.len > MAX_MSG_TEXT || count + c.count > MAX_MSG_COMPONENTS)) {
      out.push(cur);
      cur = [];
      len = 0;
      count = 0;
    }
    cur.push(c);
    len += c.len;
    count += c.count;
  }
  if (cur.length) out.push(cur);
  return out;
}

module.exports = { Card, plain, note, msg, edit, chunk, V2, EPHEMERAL, NO_PING, FOOTER_ICON_URL };
