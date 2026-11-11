const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const { RANKS, FOOTER_TEXT, FOOTER_ICON_URL } = require('./config');
const store = require('./store');
const { evaluate, applyTopBonus, personalText, describe, teamStats, buildSummary, toFa } = require('./evaluate');
const { buildWorkbook } = require('./excel');

const EPHEMERAL = MessageFlags.Ephemeral;

const STATUS_STYLE = {
  promote: { color: 0x2ecc71 },
  demote: { color: 0xe74c3c },
  warn: { color: 0xf39c12 },
  stay: { color: 0x3498db },
};

const STATUS_FA = { promote: 'ارتقا', demote: 'تنزل', warn: 'هشدار', stay: 'بدون تغییر' };

const MONTH_OPT = (o) =>
  o.setName('month').setDescription('ماه شمسی (مثلا 1405/08) یا هر تاریخ از اون ماه؛ پیش‌فرض ماه جاری');

const definitions = [
  new SlashCommandBuilder()
    .setName('performance-add')
    .setDescription('ثبت اطلاعات عملکرد ماهانه‌ی یک استف')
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
        .setDescription('کمک به مدیریت استف‌ها (اختیاری) — برای ارتقا از Sr Mod به Admin لازمه')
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

// Sr Admin و رنک‌های بالاتر پرفورمنس ندارن
function isExempt(idx) {
  return idx >= 0 && (RANKS[idx].final || RANKS[idx].manual);
}

function isAdmin(interaction) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
}

async function handleAdd(interaction) {
  const period = store.resolveMonth(interaction.options.getString('month'));
  if (!period) {
    return interaction.reply({
      content: '❌ فرمت ماه اشتباهه. هر کدوم از این‌ها درسته:\n`\u200E1405/08\u200E` (ماه شمسی)  یا  `\u200E2026-11-08\u200E` (هر تاریخ از اون ماه)',
      flags: EPHEMERAL,
    });
  }
  const label = store.monthLabel(period);
  const target = interaction.options.getUser('user');
  if (target.bot) return interaction.reply({ content: '❌ بات نمی‌تونه استف باشه.', flags: EPHEMERAL });

  const member = await interaction.guild.members.fetch(target.id).catch(() => null);
  if (!member) return interaction.reply({ content: '❌ این کاربر توی سرور نیست.', flags: EPHEMERAL });
  if (currentRankIndex(member) === -1) {
    return interaction.reply({ content: '❌ این کاربر هیچ‌کدوم از رول‌های استف رو نداره.', flags: EPHEMERAL });
  }
  if (isExempt(currentRankIndex(member))) {
    return interaction.reply({
      content: `❌ ${RANKS[currentRankIndex(member)].name} و رنک‌های بالاتر پرفورمنس ندارن و توی سیستم ثبت نمی‌شن.`,
      flags: EPHEMERAL,
    });
  }

  const existing = store.getRecord(period, target.id);
  if (existing?.applied) {
    return interaction.reply({
      content: `❌ گزارش ${label} این استف قبلاً ارسال و رنکش اعمال شده؛ دیگه قابل تغییر نیست.`,
      flags: EPHEMERAL,
    });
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
  store.setRecord(period, target.id, rec);

  return interaction.reply({
    content:
      `✅ اطلاعات ${existing ? '(جایگزین قبلی شد) ' : ''}ثبت شد برای ${target} — ${label}\n` +
      `مجازات: ${rec.punish} | تیکت: ${rec.ticket} | پلی‌تایم: ${rec.playtime} ساعت | کیفیت تیکت: ${rec.rate}/100 | کمک به مدیریت استف‌ها: ${rec.help ? 'True' : 'False'}`,
    flags: EPHEMERAL,
    allowedMentions: { parse: [] },
  });
}

async function handleRemove(interaction) {
  const period = store.resolveMonth(interaction.options.getString('month'));
  if (!period) {
    return interaction.reply({
      content: '❌ فرمت ماه اشتباهه. هر کدوم از این‌ها درسته:\n`\u200E1405/08\u200E` (ماه شمسی)  یا  `\u200E2026-11-08\u200E` (هر تاریخ از اون ماه)',
      flags: EPHEMERAL,
    });
  }
  const label = store.monthLabel(period);
  const target = interaction.options.getUser('user');
  const old = store.removeRecord(period, target.id);
  if (!old) {
    return interaction.reply({
      content: `❌ برای ${target} توی ${label} اطلاعاتی ثبت نشده.`,
      flags: EPHEMERAL,
      allowedMentions: { parse: [] },
    });
  }
  return interaction.reply({
    content:
      `🗑️ اطلاعات ${label} برای ${target} حذف شد.` +
      (old.applied ? '\n⚠️ این گزارش قبلاً ارسال شده بود؛ تغییر رولی که اعمال شده برنمی‌گرده.' : ''),
    flags: EPHEMERAL,
    allowedMentions: { parse: [] },
  });
}

function buildEmbed(member, rec, result, text, roleError, index) {
  const style = STATUS_STYLE[result.status];
  let desc = text;
  if (roleError) desc += `\n\n❗ تغییر رول خودکار انجام نشد: ${roleError}`;

  return new EmbedBuilder()
    .setColor(style.color)
    .setTitle(`${toFa(index)}. ${member.displayName}`)
    .setDescription(desc.slice(0, 4000))
    .addFields(
      { name: '⏱️ پلی‌تایم', value: `${toFa(rec.playtime)} ساعت`, inline: true },
      { name: '🎫 تیکت', value: toFa(rec.ticket), inline: true },
      { name: '⭐ کیفیت تیکت', value: `${toFa(rec.rate)}/۱۰۰`, inline: true },
      { name: '🔨 مجازات', value: toFa(rec.punish), inline: true },
      { name: '🤝 کمک به مدیریت استف‌ها', value: rec.help ? 'بله' : 'خیر', inline: true }
    )
    .setFooter({ text: FOOTER_TEXT, iconURL: FOOTER_ICON_URL });
}

// طول کل Embed (محدودیت دیسکورد: 6000 کاراکتر برای هر پیام)
function embedSize(e) {
  const d = e.toJSON();
  return (
    (d.title || '').length +
    (d.description || '').length +
    (d.footer?.text || '').length +
    (d.fields || []).reduce((s, f) => s + f.name.length + f.value.length, 0)
  );
}

function buildDmEmbed(text, label) {
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`📩 گزارش شخصی عملکرد — ${label}`)
    .setDescription(text.slice(0, 4000))
    .setFooter({ text: FOOTER_TEXT, iconURL: FOOTER_ICON_URL });
}

async function handlePerformance(interaction) {
  const period = store.resolveMonth(interaction.options.getString('month'));
  if (!period) {
    return interaction.reply({
      content: '❌ فرمت ماه اشتباهه. هر کدوم از این‌ها درسته:\n`\u200E1405/08\u200E` (ماه شمسی)  یا  `\u200E2026-11-08\u200E` (هر تاریخ از اون ماه)',
      flags: EPHEMERAL,
    });
  }
  const label = store.monthLabel(period);
  const channel = interaction.options.getChannel('channel');

  // فقط خود اجراکننده می‌بینه؛ پیام عمومی با channel.send فرستاده می‌شه
  // تا روی Embed عبارت «X used /performance» نیاد.
  await interaction.deferReply({ flags: EPHEMERAL });

  // Sr Admin و بالاتر پرفورمنس ندارن و توی گزارش نمیان
  const records = [];
  for (const [id, rec] of Object.entries(store.getMonth(period))) {
    const mem = await interaction.guild.members.fetch(id).catch(() => null);
    if (mem && isExempt(currentRankIndex(mem))) continue;
    records.push([id, rec]);
  }
  if (!records.length) {
    return interaction.editReply(`❌ برای ${label} هیچ اطلاعاتی ثبت نشده.`);
  }

  const team = teamStats(records);
  const embeds = [];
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
        store.setRecord(period, userId, {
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
    embeds.push(buildEmbed(member, rec, res, describe(fromIdx, rec, res, t, `${member}`), roleError, index));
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

  if (!embeds.length) {
    return interaction.editReply(`❌ هیچ استف معتبری برای گزارش پیدا نشد.${skipped.length ? '\n' + skipped.join('\n') : ''}`);
  }

  // نتیجه‌گیری و تشکر در انتهای گزارش
  const sum = buildSummary(items, label);
  embeds.push(
    new EmbedBuilder()
      .setColor(sum.color)
      .setTitle('📋 نتیجه‌گیری')
      .setDescription(sum.text.slice(0, 4000))
      .addFields(sum.fields)
      .setFooter({ text: FOOTER_TEXT, iconURL: FOOTER_ICON_URL })
  );

  // تقسیم به پیام‌ها بر اساس حد 6000 کاراکتر و حداکثر 5 Embed
  const chunks = [];
  let cur = [];
  let curSize = 0;
  for (const e of embeds) {
    const s = embedSize(e);
    if (cur.length && (cur.length >= 5 || curSize + s > 5500)) {
      chunks.push(cur);
      cur = [];
      curSize = 0;
    }
    cur.push(e);
    curSize += s;
  }
  if (cur.length) chunks.push(cur);

  let lastMsg = null;
  try {
    for (let i = 0; i < chunks.length; i++) {
      const payload = { embeds: chunks[i], allowedMentions: { parse: i === 0 ? ['everyone'] : [] } };
      if (i === 0) {
        payload.content = `@everyone\n📊 گزارش عملکرد استف — ${label}`;
      }
      lastMsg = await channel.send(payload);
    }
  } catch (err) {
    return interaction.editReply(`❌ ارسال به ${channel} ناموفق بود: ${err.message}`);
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
      `💬 این ترد برای گفتگو، پرسش و بازخورد درباره‌ی گزارش عملکرد **${label}** است.\n` +
        'هر سوال یا نظری درباره‌ی گزارش دارید همین‌جا بنویسید؛ لطفاً محترمانه و مشخص باشد.'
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
      await d.member.send({ embeds: [buildDmEmbed(d.text, label)] });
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
    const buf = await buildWorkbook(rows, period, summary);
    await interaction.user.send({
      content: `📎 خروجی اکسل گزارش ${label}`,
      files: [{ attachment: buf, name: `performance-${period}.xlsx` }],
    });
    notes.push('📎 فایل اکسل به DM شما ارسال شد.');
  } catch (err) {
    notes.push(`⚠️ ارسال اکسل به DM شما ناموفق بود (DM بسته است یا پکیج exceljs نصب نیست): ${err.message}`);
  }

  return interaction.editReply({
    content:
      `✅ گزارش ${label} برای ${items.length} نفر توی ${channel} ارسال شد.\n${notes.join('\n')}` +
      (skipped.length ? `\n\nردشده:\n${skipped.join('\n')}` : ''),
    allowedMentions: { parse: [] },
  });
}

async function handle(interaction) {
  if (!interaction.isChatInputCommand()) return;
  if (!['performance-add', 'performance-remove', 'performance'].includes(interaction.commandName)) return;
  if (!isAdmin(interaction)) {
    return interaction.reply({ content: '❌ دسترسی نداری.', flags: EPHEMERAL });
  }
  try {
    if (interaction.commandName === 'performance-add') await handleAdd(interaction);
    else if (interaction.commandName === 'performance-remove') await handleRemove(interaction);
    else await handlePerformance(interaction);
  } catch (err) {
    console.error(err);
    const msg = '❌ خطای غیرمنتظره رخ داد.';
    if (interaction.deferred || interaction.replied) interaction.editReply(msg).catch(() => {});
    else interaction.reply({ content: msg, flags: EPHEMERAL }).catch(() => {});
  }
}

module.exports = { definitions, handle };
