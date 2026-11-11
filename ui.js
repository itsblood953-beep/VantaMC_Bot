// ابزار ساخت پیام‌ها با Embed (نسخه‌ی غیر Components V2)
// API هم‌شکل نسخه‌ی V2 هست تا بقیه‌ی فایل‌ها (commands.js / vacation.js) ساده بمونن.
const { EmbedBuilder, MessageFlags } = require('discord.js');
const { FOOTER_TEXT, FOOTER_ICON_URL } = require('./config');

const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PING = { parse: [] };

// محدودیت‌های دیسکورد: حداکثر ۱۰ Embed و ۶۰۰۰ کاراکتر برای هر پیام (اینجا ۵ Embed و ۵۵۰۰ کاراکتر)
const MAX_DESC = 3800;
const MAX_FIELD = 1000;
const MAX_MSG_TEXT = 5500;
const MAX_MSG_EMBEDS = 5;

class Card {
  constructor(color) {
    this.color = color;
    this.title = null;
    this.desc = [];
    this.fieldList = [];
    this.footerOn = false;
    this.rows = [];
    this.len = 0;
    this.count = 1;
  }

  // متنی که با «## » شروع بشه و هنوز عنوانی نباشه، می‌شه عنوان Embed؛ بقیه می‌رن توی توضیحات
  text(t) {
    const s = String(t ?? '').trim();
    if (!s) return this;
    if (this.title === null && s.startsWith('## ') && !s.includes('\n')) {
      this.title = s.slice(3).slice(0, 250);
      this.len += this.title.length;
      return this;
    }
    this.desc.push(s);
    this.len += s.length;
    return this;
  }

  // عنوان (و در صورت وجود چند خط توضیح زیرش)؛ thumbUrl توی نسخه‌ی Embed استفاده نمی‌شه
  head(t) {
    return this.text(t.startsWith('## ') ? t.split('\n')[0] : t) && this._rest(t);
  }
  _rest(t) {
    const lines = t.split('\n');
    if (t.startsWith('## ') && lines.length > 1) this.text(lines.slice(1).join('\n'));
    return this;
  }

  sep() {
    return this;
  }

  // فیلدهای کوتاه: کنار هم (inline)
  fields(list) {
    for (const f of list.filter(Boolean)) {
      const [name, value] = f;
      this.fieldList.push({ name: String(name).slice(0, 250), value: String(value).slice(0, MAX_FIELD) || '—', inline: true });
      this.len += String(name).length + String(value).length;
    }
    return this;
  }

  // فیلد بلند: تمام‌عرض
  block(name, value) {
    this.fieldList.push({ name: String(name).slice(0, 250), value: String(value).slice(0, MAX_FIELD), inline: false });
    this.len += String(name).length + String(value).length;
    return this;
  }

  // دکمه‌ها زیر Embed میان
  row(actionRow) {
    this.rows.push(actionRow);
    return this;
  }

  footer() {
    this.footerOn = true;
    this.len += FOOTER_TEXT.length;
    return this;
  }

  build() {
    const e = new EmbedBuilder();
    if (this.color != null) e.setColor(this.color);
    if (this.title) e.setTitle(this.title);
    if (this.desc.length) e.setDescription(this.desc.join('\n\n').slice(0, MAX_DESC));
    if (this.fieldList.length) e.addFields(this.fieldList);
    if (this.footerOn) e.setFooter({ text: FOOTER_TEXT, iconURL: FOOTER_ICON_URL });
    return e;
  }
}

// متن ساده (توی نسخه‌ی Embed می‌شه content پیام، مثل هدر @everyone)
function plain(content) {
  return { content, len: 0, count: 0 };
}

// پیام کوتاه: عنوان + متن
function note(color, title, body) {
  const c = new Card(color).text(`## ${title}`);
  if (body) c.text(body);
  return c;
}

const split = (items) => ({
  content: items.filter((c) => c.content !== undefined).map((c) => c.content).join('\n') || undefined,
  embeds: items.filter((c) => c instanceof Card).map((c) => c.build()),
  components: items.filter((c) => c instanceof Card).flatMap((c) => c.rows),
});

// payload ارسال/پاسخ
function msg(items, { ephemeral = false, allowedMentions = NO_PING } = {}) {
  const { content, embeds, components } = split(items);
  const p = { embeds, components, allowedMentions };
  if (content) p.content = content;
  if (ephemeral) p.flags = EPHEMERAL;
  return p;
}

// payload ویرایش (editReply / message.edit)؛ components خالی یعنی دکمه‌های قبلی پاک بشن
function edit(items, allowedMentions = NO_PING) {
  const { content, embeds, components } = split(items);
  return { content: content ?? null, embeds, components, allowedMentions };
}

// تقسیم کارت‌ها به پیام‌هایی که توی محدودیت‌ها بمونن
function chunk(cards, { startLen = 0 } = {}) {
  const out = [];
  let cur = [];
  let len = startLen;
  for (const c of cards) {
    if (cur.length && (cur.length >= MAX_MSG_EMBEDS || len + c.len > MAX_MSG_TEXT)) {
      out.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(c);
    len += c.len;
  }
  if (cur.length) out.push(cur);
  return out;
}

module.exports = { Card, plain, note, msg, edit, chunk, EPHEMERAL, NO_PING, FOOTER_ICON_URL };
