const fs = require('fs');
const path = require('path');
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
} = require('discord.js');
const { RANKS, VACATION, GUILD_ID } = require('./config');
const { toFa } = require('./evaluate');
const ui = require('./ui2');
const { Card } = ui;

const ICON = ui.FOOTER_ICON_URL;
const RED = 0xe74c3c;
const GREEN = 0x2ecc71;
const ORANGE = 0xf39c12;

// پاسخ‌های کوتاه (فقط برای کاربر)
const say = (i, color, title, body) => i.reply(ui.msg([ui.note(color, title, body)], { ephemeral: true }));
const DAY = 86400000;
const CHECK_EVERY = 60 * 1000;

// ساختار: { "<id>": { id, userId, name, rankName, days, reason, status: pending|active|rejected|ended,
//   requestedAt, channelId, messageId, decidedBy, startsAt, endsAt, endedAt } }
let db = {};

function load() {
  try {
    db = JSON.parse(fs.readFileSync(VACATION.file, 'utf8'));
  } catch {
    db = {};
  }
}

function save() {
  fs.mkdirSync(path.dirname(VACATION.file), { recursive: true });
  const tmp = VACATION.file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, VACATION.file);
}

load();

// ---------- ابزارها ----------
const ts = (ms, style = 'F') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const faDays = (n) => `${toFa(n)} روز`;

function parseDays(input) {
  const norm = String(input || '')
    .replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x06f0)
    .replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660)
    .trim();
  if (!/^\d{1,3}$/.test(norm)) return null;
  const n = Number(norm);
  return n >= 1 && n <= VACATION.maxDays ? n : null;
}

const rulesText = () =>
  [
    `• حداکثر مدت مرخصی ${toFa(VACATION.maxDays)} روز است.`,
    '• مرخصی فقط بعد از تأیید مدیریت فعال می‌شود.',
    '• مدت رول مرخصی دقیقاً برابر تعداد روزهای تأییدشده است.',
    '• هر استف هم‌زمان فقط یک درخواست در انتظار یا فعال می‌تواند داشته باشد.',
    '• با پایان مدت، رول مرخصی خودکار برداشته می‌شود و باید به فعالیت برگردید.',
  ].join('\n');

const STATE = {
  pending: { color: 0xf39c12, label: '⏳ در انتظار بررسی' },
  active: { color: 0x2ecc71, label: '✅ تأیید شد؛ مرخصی فعال است' },
  rejected: { color: 0xe74c3c, label: '❌ رد شد' },
  ended: { color: 0x3498db, label: '🏁 مرخصی به پایان رسید' },
};

const decisionRow = (id) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`vacation:approve:${id}`).setLabel('تأیید').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`vacation:reject:${id}`).setLabel('رد').setEmoji('❌').setStyle(ButtonStyle.Danger)
  );

// کارت درخواست مرخصی (تا وقتی در انتظاره دکمه‌های تأیید/رد داخلش هست)
function requestCard(rec) {
  const st = STATE[rec.status];
  const c = new Card(st.color)
    .head(`## 🏖️ درخواست مرخصی\n<@${rec.userId}> درخواست مرخصی ثبت کرده است.`, rec.avatar || ICON)
    .sep()
    .fields([
      ['👤 نام استف', `${rec.name} (<@${rec.userId}>)`],
      ['🎖️ رنک', rec.rankName || '—'],
      ['📅 مدت درخواستی', faDays(rec.days)],
    ])
    .block('📝 دلیل', rec.reason.slice(0, 1000))
    .sep()
    .block('📜 شرایط مرخصی', rulesText())
    .sep()
    .fields([
      ['📌 وضعیت', st.label],
      rec.decidedBy && [rec.status === 'rejected' ? '❌ رد‌کننده' : '✅ تأییدکننده', `<@${rec.decidedBy}>`],
      rec.startsAt && ['🟢 شروع', ts(rec.startsAt)],
      rec.startsAt && ['🔴 پایان', ts(rec.endsAt)],
    ]);
  if (rec.status === 'pending') c.row(decisionRow(rec.id), 2);
  return c.footer();
}

function openRequestOf(userId) {
  return Object.values(db).find((v) => v.userId === userId && (v.status === 'pending' || v.status === 'active'));
}

const hasStaffRole = (member) => RANKS.some((r) => member.roles.cache.has(r.roleId));

function rankNameOf(member) {
  let n = null;
  RANKS.forEach((r) => {
    if (member.roles.cache.has(r.roleId)) n = r.name;
  });
  return n;
}

async function findRequestChannel(guild) {
  if (VACATION.channelId) return guild.channels.fetch(VACATION.channelId).catch(() => null);
  const all = await guild.channels.fetch().catch(() => null);
  return all?.find((c) => c && c.name === VACATION.channelName && c.isTextBased()) ?? null;
}

// ---------- دستورها ----------
const definitions = [
  new SlashCommandBuilder()
    .setName('vacation-panel')
    .setDescription('ارسال پنل درخواست مرخصی برای استف‌ها')
    .addChannelOption((o) =>
      o
        .setName('channel')
        .setDescription('چنل پنل (پیش‌فرض: همین چنل)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
].map((c) => c.toJSON());

async function handlePanel(interaction) {
  const channel = interaction.options.getChannel('channel') || interaction.channel;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('vacation:open').setLabel('ثبت درخواست مرخصی').setEmoji('📝').setStyle(ButtonStyle.Primary)
  );
  const card = new Card(0x5865f2)
    .head('## 🏖️ درخواست مرخصی', ICON)
    .text('اگر نیاز به مرخصی دارید، دکمه‌ی زیر را بزنید و فرم را پر کنید. درخواست شما برای مدیریت ارسال می‌شود و نتیجه از طریق پیام خصوصی به شما اطلاع داده خواهد شد.')
    .sep()
    .block('📜 شرایط مرخصی', rulesText())
    .sep()
    .row(row, 1)
    .footer();
  await channel.send(ui.msg([card]));
  return say(interaction, GREEN, '✅ پنل ارسال شد', `پنل مرخصی توی ${channel} ارسال شد.`);
}

// ---------- فرم ----------
async function handleOpen(interaction) {
  const member = interaction.member;
  if (!member || !hasStaffRole(member)) {
    return say(interaction, RED, '❌ دسترسی ندارید', 'فقط استف‌ها می‌توانند درخواست مرخصی ثبت کنند.');
  }
  const open = openRequestOf(interaction.user.id);
  if (open) {
    const msg =
      open.status === 'active'
        ? `شما همین الان مرخصی فعال دارید که ${ts(open.endsAt, 'R')} تمام می‌شود.`
        : 'درخواست قبلی شما هنوز در انتظار بررسی است.';
    return say(interaction, ORANGE, '⚠️ درخواست باز دارید', msg);
  }
  const modal = new ModalBuilder()
    .setCustomId('vacation:modal')
    .setTitle('فرم درخواست مرخصی')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('days')
          .setLabel(`مدت مرخصی (روز، حداکثر ${toFa(VACATION.maxDays)})`)
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(3)
          .setPlaceholder('مثلا 7')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('reason')
          .setLabel('دلیل مرخصی')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setMinLength(5)
          .setMaxLength(500)
      )
    );
  return interaction.showModal(modal);
}

async function handleModal(interaction) {
  const member = interaction.member;
  if (!member || !hasStaffRole(member)) {
    return say(interaction, RED, '❌ دسترسی ندارید', 'فقط استف‌ها می‌توانند درخواست مرخصی ثبت کنند.');
  }
  if (openRequestOf(interaction.user.id)) {
    return say(interaction, ORANGE, '⚠️ درخواست باز دارید', 'شما یک درخواست در انتظار یا مرخصی فعال دارید.');
  }
  const days = parseDays(interaction.fields.getTextInputValue('days'));
  if (!days) {
    return say(interaction, RED, '❌ مدت نامعتبر', `مدت مرخصی باید یک عدد صحیح بین ${toFa(1)} تا ${toFa(VACATION.maxDays)} روز باشد.`);
  }
  const reason = interaction.fields.getTextInputValue('reason').trim();

  const channel = await findRequestChannel(interaction.guild);
  if (!channel) {
    return say(interaction, RED, '❌ چنل پیدا نشد', `چنلی با اسم \`${VACATION.channelName}\` پیدا نشد. به مدیریت اطلاع بدهید.`);
  }

  const id = `${interaction.user.id}${Date.now().toString(36)}`;
  const rec = {
    id,
    userId: interaction.user.id,
    name: member.displayName,
    rankName: rankNameOf(member),
    avatar: member.displayAvatarURL?.({ size: 128 }),
    days,
    reason,
    status: 'pending',
    requestedAt: Date.now(),
  };

  let msg;
  try {
    msg = await channel.send(ui.msg([requestCard(rec)]));
  } catch (err) {
    return say(interaction, RED, '❌ ارسال ناموفق بود', err.message);
  }
  rec.channelId = channel.id;
  rec.messageId = msg.id;
  db[id] = rec;
  save();

  return interaction.reply(
    ui.msg(
      [
        new Card(GREEN)
          .text('## ✅ درخواست ثبت شد')
          .text('درخواست مرخصی شما برای مدیریت ارسال شد. نتیجه از طریق پیام خصوصی به شما اطلاع داده می‌شود.')
          .sep()
          .fields([['📅 مدت', faDays(days)]]),
      ],
      { ephemeral: true }
    )
  );
}

// ---------- تأیید / رد ----------
async function dm(user, card) {
  try {
    await user.send(ui.msg([card]));
    return true;
  } catch {
    return false;
  }
}

async function handleDecision(interaction, action, id) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return say(interaction, RED, '❌ دسترسی ندارید', 'فقط ادمین‌ها می‌توانند درخواست مرخصی را بررسی کنند.');
  }
  const rec = db[id];
  if (!rec || rec.status !== 'pending') {
    return say(interaction, ORANGE, '⚠️ قابل بررسی نیست', 'این درخواست قبلاً بررسی شده یا وجود ندارد.');
  }

  await interaction.deferUpdate();
  const member = await interaction.guild.members.fetch(rec.userId).catch(() => null);

  if (action === 'approve') {
    if (!member) {
      return interaction.followUp(ui.msg([ui.note(RED, '❌ استف توی سرور نیست', 'این کاربر از سرور رفته؛ رول داده نشد.')], { ephemeral: true }));
    }
    try {
      await member.roles.add(VACATION.roleId, 'Vacation approved');
    } catch (err) {
      return interaction.followUp(
        ui.msg(
          [ui.note(RED, '❌ دادن رول ناموفق بود', `${err.message}\nرول بات باید بالاتر از رول مرخصی باشد و پرمیشن Manage Roles داشته باشد.`)],
          { ephemeral: true }
        )
      );
    }
    rec.status = 'active';
    rec.decidedBy = interaction.user.id;
    rec.startsAt = Date.now();
    rec.endsAt = rec.startsAt + rec.days * DAY;
    save();
    await interaction.editReply(ui.edit([requestCard(rec)]));
    await dm(
      member.user,
      new Card(GREEN)
        .head('## ✅ مرخصی شما تأیید شد', ICON)
        .text('درخواست مرخصی شما تأیید شد و رول مرخصی به شما داده شد.')
        .sep()
        .fields([
          ['📅 مدت', faDays(rec.days)],
          ['🔴 پایان مرخصی', `${ts(rec.endsAt)} (${ts(rec.endsAt, 'R')})`],
        ])
        .footer()
    );
  } else {
    rec.status = 'rejected';
    rec.decidedBy = interaction.user.id;
    save();
    await interaction.editReply(ui.edit([requestCard(rec)]));
    if (member) {
      await dm(
        member.user,
        new Card(RED)
          .head('## ❌ درخواست مرخصی رد شد', ICON)
          .text('متأسفانه درخواست مرخصی شما تأیید نشد. برای اطلاعات بیشتر با مدیریت در ارتباط باشید.')
          .footer()
      );
    }
  }
}

// ---------- پایان خودکار مرخصی ----------
let ticking = false;

async function tick(client) {
  if (ticking) return;
  ticking = true;
  try {
    const due = Object.values(db).filter((v) => v.status === 'active' && v.endsAt <= Date.now());
    if (!due.length) return;
    const guild = await client.guilds.fetch(GUILD_ID);

    for (const rec of due) {
      const member = await guild.members.fetch(rec.userId).catch(() => null);
      if (member) {
        try {
          await member.roles.remove(VACATION.roleId, 'Vacation ended');
        } catch (err) {
          console.error(`Vacation role removal failed for ${rec.userId}: ${err.message}`);
          continue; // دفعه‌ی بعد دوباره تلاش می‌شه
        }
      }
      rec.status = 'ended';
      rec.endedAt = Date.now();
      save();

      if (member) {
        await dm(
          member.user,
          new Card(0x3498db)
            .head('## 🏁 پایان مرخصی', ICON)
            .text('مهلت مرخصی شما به پایان رسید. لطفاً با انرژی بیشتر و فعالیت بهتر به تیم بازگردید.')
            .footer()
        );
      }

      // بروزرسانی پیام درخواست
      try {
        const ch = await guild.channels.fetch(rec.channelId);
        const msg = await ch.messages.fetch(rec.messageId);
        await msg.edit(ui.edit([requestCard(rec)]));
      } catch {}
    }
  } catch (err) {
    console.error('Vacation check failed:', err.message);
  } finally {
    ticking = false;
  }
}

function start(client) {
  tick(client); // اگر بات وقتی آفلاین بود مرخصی تموم شده باشه، همین الان رسیدگی می‌شه
  setInterval(() => tick(client), CHECK_EVERY);
}

// ---------- روتر ----------
async function handle(interaction) {
  try {
    if (interaction.isChatInputCommand() && interaction.commandName === 'vacation-panel') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return say(interaction, RED, '❌ دسترسی ندارید', 'فقط ادمین‌ها می‌توانند پنل را بفرستند.');
      }
      return await handlePanel(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('vacation:')) {
      const [, action, id] = interaction.customId.split(':');
      if (action === 'open') return await handleOpen(interaction);
      if (action === 'approve' || action === 'reject') return await handleDecision(interaction, action, id);
    }
    if (interaction.isModalSubmit() && interaction.customId === 'vacation:modal') {
      return await handleModal(interaction);
    }
  } catch (err) {
    console.error(err);
    const payload = ui.msg([ui.note(RED, '❌ خطای غیرمنتظره', 'مشکلی پیش آمد؛ دوباره تلاش کنید.')], { ephemeral: true });
    if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
    else interaction.reply(payload).catch(() => {});
  }
}

module.exports = { definitions, handle, start, tick, parseDays };
