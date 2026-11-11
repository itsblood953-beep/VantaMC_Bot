const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { RANKS } = require('./config');
const ui = require('./ui');
const { Card } = ui;
const store = require('./store');
const { evaluate, applyTopBonus, personalText, describe, teamStats, buildSummary, toFa } = require('./evaluate');
const { buildWorkbook } = require('./excel');

const RED = 0xe74c3c;
const GREEN = 0x2ecc71;

// پاسخ‌های کوتاه (فقط برای اجراکننده)
const fail = (i, title, body) => i.reply(ui.msg([ui.note(RED, title, body)], { ephemeral: true }));
const ok = (i, title, body) => i.reply(ui.msg([ui.note(GREEN, title, body)], { ephemeral: true }));

const MONTH_ERR = [
  '❌ فرمت ماه اشتباهه',
  'هر کدوم از این‌ها درسته:\n`\u200E1405/08\u200E` (سال/ماه شمسی)\nیا هر روز دلخواه از اون ماه مثل `\u200E2026-11-08\u200E` یا `\u200E1405/08/17\u200E`',
];

const STATUS_STYLE = {
  promote: { color: 0x2ecc71 },
  demote: { color: 0xe74c3c },
  warn: { color: 0xf39c12 },
  stay: { color: 0x3498db },
};

const STATUS_FA = { promote: 'ارتقا', demote: 'تنزل', warn: 'هشدار', stay: 'بدون تغییر' };

const MONTH_OPT = (o) =>
  o.setName('month').setDescription('ماه گزارش: هر روز از اون ماه (میلادی/شمسی) یا سال/ماه شمسی مثل 1405/08؛ پیش‌فرض ماه جاری');

const definitions = [
  new SlashCommandBuilder()
    .setName('performance-add')
    .setDescription('ثبت اطلاعات عملکرد ماهانه یک استف')
    .addUserOption((o) => o.setName('user').setDescription('استف').setRequired(true))
    .addIntegerOption((o) => o.setName('punish').setDescription('تعداد مجازات').setMinValue(0).setRequired(true))
    .addIntegerOption((o) => o.setName('ticket').setDescription('تعداد تیکت').setMinValue(0).setRequired(true))
    .addNumberOption((o) => o.setName('playtime').setDescription('پلی‌تایم (ساعت)').setMinValue(0).setRequired(true))
    .addNumberOption((o) =>
      o.setName('ticket_rate').setDescription('کیفیت تیکت (از 100)').setMinValue(0).setMaxValue(100).setRequired(true)
    )
    .addBooleanOption((o) =>
      o
        .setName('staff_help')
        .setDescription('کمک به مدیریت استف‌ها (اختیاری) — برای ارتقا از Sr Mod به Jr Admin لازمه')
    )
    .addStringOption(MONTH_OPT)
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('performance-remove')
    .setDescription('حذف اطلاعات ثبت‌شده‌ی یک استف از پرفورمنس')
    .addUserOption((o) => o.setName('user').setDescription('استف').setRequired(true))
    .addStringOption(MONTH_OPT)
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('performance')
    .setDescription('ارسال گزارش عملکرد و اعمال تغییر رنک')
    .addChannelOption((o) =>
      o
        .setName('channel')
        .setDescription('چنل ارسال گزارش')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)
    )
    .addStringOption(MONTH_OPT)
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
].map((c) => c.toJSON());

function currentRankIndex(member) {
  let idx = -1;
  RANKS.forEach((r, i) => {
    if (member.roles.cache.has(r.roleId)) idx = i;
  });
  return idx;
}

function isAdmin(interaction) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
}

async function handleAdd(interaction) {
  const month = store.resolveMonth(interaction.options.getString('month'));
  if (!month) {
    return fail(interaction, ...MONTH_ERR);
  }
  const label = store.monthLabel(month);
  const target = interaction.options.getUser('user');
  if (target.bot) return fail(interaction, '❌ بات نمی‌تونه استف باشه.');

  const member = await interaction.guild.members.fetch(target.id).catch(() => null);
  if (!member) return fail(interaction, '❌ این کاربر توی سرور نیست.');
  if (currentRankIndex(member) === -1) {
    return fail(interaction, '❌ این کاربر هیچ‌کدوم از رول‌های استف رو نداره.');
  }

  const existing = store.getRecord(month, target.id);
  if (existing?.applied) {
    return fail(interaction, '❌ قابل تغییر نیست', `گزارش ${label} این استف قبلاً ارسال و رنکش اعمال شده؛ دیگه قابل تغییر نیست.`);
  }

  const rec = {
    punish: interaction.options.getInteger('punish'),
    ticket: interaction.options.getInteger('ticket'),
    playtime: interaction.options.getNumber('playtime'),
    rate: interaction.options.getNumber('ticket_rate'),
    // اگر گزینه خالی بمونه مقدار قبلی (یا False) حفظ می‌شه
    help: interaction.options.getBoolean('staff_help') ?? existing?.help ?? false,
    addedBy: interaction.user.id,
    updatedAt: new Date().toISOString(),
    applied: null,
  };
  store.setRecord(month, target.id, rec);

  return interaction.reply(
    ui.msg(
      [
        new Card(GREEN)
          .text(`## ✅ اطلاعات ثبت شد${existing ? ' (جایگزین قبلی شد)' : ''}`)
          .text(`${target} — ${label}`)
          .sep()
          .fields([
            ['🔨 مجازات', rec.punish],
            ['🎫 تیکت', rec.ticket],
            ['⏱️ پلی‌تایم', `${rec.playtime} ساعت`],
            ['⭐ کیفیت تیکت', `${rec.rate}/100`],
            ['🤝 کمک به مدیریت استف‌ها', rec.help ? 'True' : 'False'],
          ]),
      ],
      { ephemeral: true }
    )
  );
}

async function handleRemove(interaction) {
  const month = store.resolveMonth(interaction.options.getString('month'));
  if (!month) {
    return fail(interaction, ...MONTH_ERR);
  }
  const label = store.monthLabel(month);
  const target = interaction.options.getUser('user');
  const old = store.removeRecord(month, target.id);
  if (!old) {
    return fail(interaction, '❌ اطلاعاتی پیدا نشد', `برای ${target} توی ${label} اطلاعاتی ثبت نشده.`);
  }
  return ok(
    interaction,
    '🗑️ اطلاعات حذف شد',
    `اطلاعات ${label} برای ${target} حذف شد.` +
      (old.applied ? '\n⚠️ این گزارش قبلاً ارسال شده بود؛ تغییر رولی که اعمال شده برنمی‌گرده.' : '')
  );
}

function buildCard(member, rec, result, text, roleError, index) {
  const style = STATUS_STYLE[result.status];
  let desc = text;
  if (roleError) desc += `\n\n❗ تغییر رول خودکار انجام نشد: ${roleError}`;

  return new Card(style.color)
    .head(`## ${toFa(index)}. ${member.displayName}`, member.displayAvatarURL({ size: 128 }))
    .text(desc.slice(0, 3000))
    .sep()
    .fields([
      ['⏱️ پلی‌تایم', `${toFa(rec.playtime)} ساعت`],
      ['🎫 تیکت', toFa(rec.ticket)],
      ['⭐ کیفیت تیکت', `${toFa(rec.rate)}/۱۰۰`],
      ['🔨 مجازات', toFa(rec.punish)],
      ['🤝 کمک به مدیریت استف‌ها', rec.help ? 'بله' : 'خیر'],
    ]);
}

function buildDmCard(text, label) {
  return new Card(0x5865f2)
    .head(`## 📩 گزارش شخصی عملکرد — ${label}`, ui.FOOTER_ICON_URL)
    .sep()
    .text(text.slice(0, 3000))
    .footer();
}

async function handlePerformance(interaction) {
  const month = store.resolveMonth(interaction.options.getString('month'));
  if (!month) {
    return fail(interaction, ...MONTH_ERR);
  }
  const label = store.monthLabel(month);
  const channel = interaction.options.getChannel('channel');

  // فقط خود اجراکننده می‌بینه؛ پیام عمومی با channel.send فرستاده می‌شه
  // تا روی Embed عبارت «X used /performance» نیاد.
  await interaction.deferReply({ flags: ui.EPHEMERAL });

  const records = Object.entries(store.getMonth(month));
  if (!records.length) {
    return interaction.editReply(ui.edit([ui.note(RED, '❌ اطلاعاتی نیست', `برای ${label} هیچ اطلاعاتی ثبت نشده.`)]));
  }

  const team = teamStats(records);
  const cards = [];
  const items = [];
  const rows = [];
  const dms = [];
  const skipped = [];
  let index = 0;

  for (const [userId, rec] of records) {
    const member = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!member) {
      skipped.push(`<@${userId}> (توی سرور نیست)`);
      continue;
    }

    const t = team.byUser[userId];
    let fromIdx;
    let res;
    let roleError = null;
    let fresh = false;

    if (rec.applied) {
      // قبلاً اعمال شده؛ همون نتیجه‌ی ذخیره‌شده نمایش داده می‌شه (رنک دوباره تغییر نمی‌کنه)
      const a = rec.applied;
      fromIdx = a.fromIdx;
      const base = evaluate(fromIdx, rec);
      res = {
        ...base,
        status: a.status,
        newIdx: a.toIdx,
        steps: a.steps ?? base.steps,
        blocked: a.blocked ?? base.blocked,
        jump: a.jump ?? false,
        bonus: !!a.bonus,
      };
    } else {
      fromIdx = currentRankIndex(member);
      if (fromIdx === -1) {
        skipped.push(`${member} (رول استف نداره)`);
        continue;
      }
      res = evaluate(fromIdx, rec);
      if (t.isTop) applyTopBonus(res, rec);

      if (res.newIdx !== fromIdx) {
        try {
          await member.roles.add(RANKS[res.newIdx].roleId, 'Performance report');
          await member.roles.remove(RANKS[fromIdx].roleId, 'Performance report');
        } catch (err) {
          roleError = err.message;
        }
      }
      if (!roleError) {
        fresh = true;
        store.setRecord(month, userId, {
          ...rec,
          applied: {
            fromIdx,
            toIdx: res.newIdx,
            status: res.status,
            steps: res.steps,
            blocked: res.blocked,
            jump: !!res.jump,
            bonus: !!res.bonus,
            by: interaction.user.id,
          },
        });
      }
    }

    index++;
    cards.push(buildCard(member, rec, res, describe(fromIdx, rec, res, t, `${member}`), roleError, index));
    items.push({ userId, status: res.status, score: res.score, rec, isTop: t.isTop });
    rows.push({
      index,
      name: member.displayName,
      id: userId,
      from: RANKS[fromIdx].name,
      to: RANKS[res.newIdx].name,
      status: STATUS_FA[res.status],
      ticket: rec.ticket,
      punish: rec.punish,
      playtime: rec.playtime,
      rate: rec.rate,
      help: rec.help ? 'بله' : 'خیر',
      shareTicket: t.share.ticket,
      sharePunish: t.share.punish,
      sharePlaytime: t.share.playtime,
      rankTicket: t.rank.ticket,
      rankPunish: t.rank.punish,
      rankPlaytime: t.rank.playtime,
      activity: t.activity,
      top: t.isTop ? '🏆' : '',
    });
    if (fresh) dms.push({ member, text: personalText(fromIdx, rec, res, t, member.displayName) });
  }

  if (!cards.length) {
    return interaction.editReply(
      ui.edit([ui.note(RED, '❌ استف معتبری پیدا نشد', skipped.length ? skipped.join('\n') : 'هیچ استف معتبری برای گزارش پیدا نشد.')])
    );
  }

  // نتیجه‌گیری و تشکر در انتهای گزارش
  const sum = buildSummary(items, label);
  cards.push(
    new Card(sum.color)
      .head('## 📋 نتیجه‌گیری', ui.FOOTER_ICON_URL)
      .sep()
      .text(sum.text)
      .sep()
      .fields(sum.fields.map((f) => [f.name, f.value]))
      .footer()
  );

  // تقسیم به پیام‌ها بر اساس محدودیت تعداد Embed و کاراکتر هر پیام
  const header = ui.plain(`@everyone\n📊 **گزارش ماهانه عملکرد استف — ${label}**`);
  const chunks = ui.chunk(cards, { startLen: header.len, startCount: header.count });

  let lastMsg = null;
  try {
    for (let i = 0; i < chunks.length; i++) {
      const list = i === 0 ? [header, ...chunks[i]] : chunks[i];
      lastMsg = await channel.send(ui.msg(list, { allowedMentions: { parse: i === 0 ? ['everyone'] : [] } }));
    }
  } catch (err) {
    return interaction.editReply(ui.edit([ui.note(RED, `❌ ارسال به ${channel.name} ناموفق بود`, err.message)]));
  }

  const notes = [];

  // ترد عمومی زیر آخرین پیام گزارش برای صحبت و پرسش
  try {
    const thread = await lastMsg.startThread({
      name: `💬 گفتگو درباره گزارش ${label}`,
      autoArchiveDuration: 10080, // 7 روز
      reason: 'Performance report discussion',
    });
    await thread.send(
      ui.msg([
        ui.note(
          0x5865f2,
          '💬 گفتگو درباره‌ی گزارش',
          `این ترد برای گفتگو، پرسش و بازخورد درباره‌ی گزارش عملکرد **${label}** است.\nهر سوال یا نظری درباره‌ی گزارش دارید همین‌جا بنویسید؛ لطفاً محترمانه و مشخص باشد.`
        ),
      ])
    );
    notes.push(`💬 ترد گفتگو ساخته شد: ${thread}`);
  } catch (err) {
    notes.push(`⚠️ ساخت ترد ناموفق بود (بات پرمیشن Create Public Threads و Send Messages in Threads لازم داره): ${err.message}`);
  }

  // پیام خصوصی شخصی برای هر استف (فقط برای گزارش‌های تازه اعمال‌شده)
  let dmOk = 0;
  const dmFail = [];
  for (const d of dms) {
    try {
      await d.member.send(ui.msg([buildDmCard(d.text, label)]));
      dmOk++;
    } catch {
      dmFail.push(`${d.member}`);
    }
  }
  if (dms.length) {
    notes.push(`📩 پیام خصوصی برای ${dmOk} نفر ارسال شد.` + (dmFail.length ? `\nDM بسته بود: ${dmFail.join('، ')}` : ''));
  }

  // فایل اکسل به DM اجراکننده
  try {
    const c = { promote: 0, demote: 0, warn: 0, stay: 0 };
    items.forEach((i) => c[i.status]++);
    const summary = [
      ['ماه', label],
      ['تعداد استف', items.length],
      ['ارتقا', c.promote],
      ['بدون تغییر', c.stay],
      ['هشدار', c.warn],
      ['تنزل', c.demote],
      ['کل تیکت', team.totals.ticket],
      ['کل مجازات', team.totals.punish],
      ['کل پلی‌تایم (ساعت)', team.totals.playtime],
    ];
    const buf = await buildWorkbook(rows, month, summary);
    await interaction.user.send({
      ...ui.msg([ui.note(0x217346, '📎 خروجی اکسل', `فایل اکسل گزارش ${label}`)]),
      files: [{ attachment: buf, name: `performance-monthly-${month}.xlsx` }],
    });
    notes.push('📎 فایل اکسل به DM شما ارسال شد.');
  } catch (err) {
    notes.push(`⚠️ ارسال اکسل به DM شما ناموفق بود (DM بسته است یا پکیج exceljs نصب نیست): ${err.message}`);
  }

  const done = new Card(GREEN)
    .text('## ✅ گزارش ارسال شد')
    .text(`گزارش ${label} برای ${items.length} نفر توی ${channel} ارسال شد.`)
    .sep()
    .text(notes.join('\n'));
  if (skipped.length) done.sep().block('ردشده', skipped.join('\n'));
  return interaction.editReply(ui.edit([done]));
}

async function handle(interaction) {
  if (!interaction.isChatInputCommand()) return;
  if (!['performance-add', 'performance-remove', 'performance'].includes(interaction.commandName)) return;
  if (!isAdmin(interaction)) {
    return fail(interaction, '❌ دسترسی نداری.');
  }
  try {
    if (interaction.commandName === 'performance-add') await handleAdd(interaction);
    else if (interaction.commandName === 'performance-remove') await handleRemove(interaction);
    else await handlePerformance(interaction);
  } catch (err) {
    console.error(err);
    const card = ui.note(RED, '❌ خطای غیرمنتظره رخ داد.');
    if (interaction.deferred || interaction.replied) interaction.editReply(ui.edit([card])).catch(() => {});
    else interaction.reply(ui.msg([card], { ephemeral: true })).catch(() => {});
  }
}

module.exports = { definitions, handle };
