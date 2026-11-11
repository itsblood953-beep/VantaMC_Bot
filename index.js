const { Client, GatewayIntentBits, Partials, Events } = require('discord.js');
const { spawn } = require('child_process');
const { TOKEN, GUILD_ID, RANKS, RESTART_USER_ID, VACATION } = require('./config');
const commands = require('./commands');
const store = require('./store');
const vacation = require('./vacation');
const ui = require('./ui');

const missing = [];
if (!TOKEN) missing.push('DISCORD_TOKEN');
if (!process.env.CLIENT_ID) missing.push('CLIENT_ID');
if (!GUILD_ID) missing.push('GUILD_ID');
RANKS.forEach((r) => {
  if (!r.roleId) missing.push(`ROLE_${r.key}`);
});
if (!VACATION.roleId) missing.push('ROLE_VACATION');
if (missing.length) {
  console.error('این مقادیر توی .env خالی هستن:\n - ' + missing.join('\n - '));
  process.exit(1);
}

// GuildMembers یک Privileged Intent هست؛ توی Developer Portal باید روشن باشه.
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel, Partials.Message],
});

client.once(Events.ClientReady, async (c) => {
  const guild = await c.guilds.fetch(GUILD_ID);
  await guild.commands.set([...commands.definitions, ...vacation.definitions]);
  vacation.start(c);
  console.log(`Logged in as ${c.user.tag} | commands registered`);
});

client.on(Events.InteractionCreate, (i) => {
  commands.handle(i);
  vacation.handle(i);
});

// ری‌استارت: اگر زیر pm2 (یا RESTART_MODE=exit) اجرا بشه فقط خارج می‌شه تا خودش دوباره بالا بیاد،
// در غیر این‌صورت یک پروسه‌ی جدید از همین بات اجرا می‌کنه.
function restart() {
  client.destroy();
  if (process.env.pm_id === undefined && process.env.RESTART_MODE !== 'exit') {
    spawn(process.argv[0], process.argv.slice(1), {
      cwd: process.cwd(),
      detached: true,
      stdio: 'inherit',
    }).unref();
  }
  process.exit(0);
}

// DM از RESTART_USER_ID با متن +Restart
client.on(Events.MessageCreate, async (msg) => {
  if (msg.guild || msg.author.bot) return;
  if (msg.author.id !== RESTART_USER_ID) return;
  if (msg.content.trim().toLowerCase() !== '+restart') return;

  const removed = store.clearPending();
  await msg
    .reply(ui.msg([ui.note(0x2ecc71, '✅ ری‌استارت', `${removed} رکورد ثبت‌شده‌ی ارسال‌نشده پاک شد. بات در حال ری‌استارت است...`)]))
    .catch(() => {});
  restart();
});

client.login(TOKEN);
