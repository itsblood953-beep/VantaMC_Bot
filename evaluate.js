const { RANKS, JUMP } = require('./config');

const LABELS = {
  playtime: 'پلی‌تایم',
  ticket: 'تعداد تیکت',
  rate: 'کیفیت تیکت',
  punish: 'مجازات',
};

const FA = '۰۱۲۳۴۵۶۷۸۹';
const toFa = (v) => String(v).replace(/\d/g, (d) => FA[d]).replace(/\./g, '٫');

function fmt(key, v) {
  if (key === 'playtime') return `${v} ساعت`;
  if (key === 'rate') return `${v}/100`;
  return `${v}`;
}

const ratio = (v, r) => (r > 0 ? v / r : 1);

function ratios(stats, req) {
  return {
    playtime: ratio(stats.playtime, req.playtime),
    ticket: ratio(stats.ticket, req.ticket),
    rate: ratio(stats.rate, req.rate),
    punish: ratio(stats.punish, req.punish),
  };
}

// کیفیت تیکت وزن دو برابر داره
function score(r) {
  const c = (x) => Math.min(x, 1.25);
  return (c(r.playtime) + c(r.ticket) + c(r.punish) + 2 * c(r.rate)) / 5;
}

// حداکثر تعداد پله‌ی ارتقا در یک گزارش
const MAX_PROMOTE_STEPS = 3;

// رنک بعدیِ قابل‌دسترسی با ارتقای خودکار (رنک‌های manual بالاتر از سقف هستن)
const nextRank = (i) => (RANKS[i + 1] && !RANKS[i + 1].manual ? RANKS[i + 1] : null);

const meets = (r) => Object.values(r).every((x) => x >= 1);

// شرط ویژه برای خروج از یک رنک به رنک بالاتر (config.js → gate). null یعنی مشکلی نیست.
function gateReason(i, stats) {
  const g = RANKS[i].gate;
  if (!g) return null;
  if (g.helpStaff && !stats.help) return 'help';
  if (g.minRate && stats.rate < g.minRate) return 'rate';
  return null;
}

// رنک‌هایی که skip: true دارن (Sr Helper) مرحله‌ی گذرا هستن و ارتقا از روشون رد می‌شه
function nextIdx(i) {
  let j = i + 1;
  while (RANKS[j] && RANKS[j].skip && RANKS[j + 1]) j++;
  return j;
}
function prevIdx(i) {
  let j = i - 1;
  while (j > 0 && RANKS[j].skip) j--;
  return j;
}

/**
 * قوانین:
 * - ارتقا: شرایط رنک بعدی کامل باشه (تا MAX_PROMOTE_STEPS پله) و شرط ویژه‌ی رنک فعلی (gate) هم رد شده باشه
 * - تنزل: امتیاز کلی زیر 0.5 یا کیفیت تیکت بیش از 20 امتیاز زیر حداقل رنک فعلی
 * - هشدار: شرایط رنک فعلی کامل نیست ولی تا حد تنزل نرسیده
 */
function evaluate(idx, stats) {
  const cur = RANKS[idx];
  const rc = ratios(stats, cur.req);
  const sc = score(rc);

  let status = 'stay';
  let at = idx;
  let steps = 0;
  let blocked = null;

  while (steps < MAX_PROMOTE_STEPS && nextRank(at) && meets(ratios(stats, nextRank(at).req))) {
    const reason = gateReason(at, stats);
    if (reason) {
      blocked = { idx: at, reason };
      break;
    }
    at = nextIdx(at);
    steps++;
  }

  // ارتقای ویژه‌ی مستقیم (Helper / Mod ➜ Admin) با staff_help و 2 برابر حداقل شرایط
  let jump = false;
  const target = RANKS.findIndex((r) => r.key === JUMP.toKey);
  if (cur.jump && stats.help && nextRank(idx) && target > at) {
    const base = nextRank(idx).req;
    const m = JUMP.multiplier;
    if (
      stats.playtime >= base.playtime * m &&
      stats.ticket >= base.ticket * m &&
      stats.punish >= base.punish * m &&
      stats.rate >= RANKS[target].req.rate
    ) {
      jump = true;
      at = target;
      steps = 1;
      blocked = null;
    }
  }

  let newIdx = idx;
  if (jump) {
    status = 'promote';
    newIdx = at;
  } else if (steps > 0) {
    status = 'promote';
    newIdx = at;
  } else if (!blocked && idx > 0 && (sc < 0.5 || stats.rate < cur.req.rate - 20)) {
    status = 'demote';
    newIdx = prevIdx(idx);
  } else if (!blocked && !meets(rc)) {
    status = 'warn';
  }
  return { status, newIdx, steps, blocked, jump, score: sc, ratios: rc };
}

// نفر اول فعالیت تیم: علاوه بر رنک‌آپ اصلی، یک پله‌ی اضافه (فقط اگر ارتقا گرفته و شرط ویژه‌ی رنک مقصد مانع نباشه)
function applyTopBonus(res, stats) {
  if (res.status !== 'promote' || res.blocked) return res;
  if (!nextRank(res.newIdx) || gateReason(res.newIdx, stats)) return res;
  res.newIdx = nextIdx(res.newIdx);
  res.steps += 1;
  res.bonus = true;
  return res;
}

// سهم (درصد) و رتبه‌ی هر استف از کل تیم در تیکت، مجازات و پلی‌تایم
function teamStats(entries) {
  const keys = ['ticket', 'punish', 'playtime'];
  const n = entries.length;
  const totals = {};
  keys.forEach((k) => (totals[k] = entries.reduce((s, [, r]) => s + (r[k] || 0), 0)));
  const byUser = {};
  for (const [id, r] of entries) {
    const u = { n, share: {}, rank: {} };
    for (const k of keys) {
      u.share[k] = totals[k] > 0 ? Math.round((r[k] / totals[k]) * 1000) / 10 : 0;
      u.rank[k] = 1 + entries.filter(([, o]) => o[k] > r[k]).length;
    }
    u.activity = Math.round((u.share.ticket + u.share.punish + u.share.playtime) * 10) / 10;
    byUser[id] = u;
  }
  // نفر اول فعالیت: بیشترین مجموع سهم (تیکت + مجازات + پلی‌تایم)؛ در تساوی، کیفیت تیکت بالاتر
  let topId = null;
  for (const [id, r] of entries) {
    if (
      topId === null ||
      byUser[id].activity > byUser[topId].activity ||
      (byUser[id].activity === byUser[topId].activity && r.rate > entries.find(([i]) => i === topId)[1].rate)
    ) {
      topId = id;
    }
  }
  for (const id of Object.keys(byUser)) byUser[id].isTop = id === topId;
  return { totals, n, byUser, topId };
}

function describe(idx, stats, res, team, mention) {
  const cur = RANKS[idx];
  const nw = RANKS[res.newIdx];
  const next = nextRank(idx);
  const sc = res.score;
  const role = (r) => `<@&${r.roleId}>`;

  let opening;
  if (sc >= 1.1) opening = 'عملکرد برجسته‌ای در این دوره داشتند و به‌وضوح بالاتر از حداقل‌های رنک فعلی عمل کردند.';
  else if (sc >= 1) opening = 'عملکرد مطلوبی در این دوره داشتند و شرایط رنک فعلی را کامل کردند.';
  else if (sc >= 0.8) opening = 'عملکرد متوسطی در این دوره داشتند و در بعضی بخش‌ها کمتر از حداقل مورد نیاز بودند.';
  else if (sc >= 0.5) opening = 'عملکرد ضعیفی در این دوره داشتند و فاصله‌ی قابل‌توجهی با شرایط رنک فعلی دارند.';
  else opening = 'در این دوره فعالیت مؤثری از ایشان مشاهده نشد و فاصله‌ی زیادی با سطح انتظار رنک فعلی دارند.';

  const L = [`عضو بعدی ${mention} هستند که ${opening}`];

  if (team) {
    L.push('\nاز نظر آماری:');
    L.push(
      `• تیکت: ${toFa(stats.ticket)} تیکت؛ رتبه ${toFa(team.rank.ticket)} بین ${toFa(team.n)} استف، با سهم حدود ${toFa(team.share.ticket)}٪ از کل تیکت‌های رسیدگی‌شده`
    );
    L.push(
      `• مجازات: ${toFa(stats.punish)} مجازات؛ رتبه ${toFa(team.rank.punish)} بین ${toFa(team.n)} استف، با سهم حدود ${toFa(team.share.punish)}٪ از کل مجازات‌های ثبت‌شده`
    );
    L.push(
      `• پلی‌تایم: ${toFa(stats.playtime)} ساعت؛ رتبه ${toFa(team.rank.playtime)} بین ${toFa(team.n)} استف، با سهم حدود ${toFa(team.share.playtime)}٪ از کل پلی‌تایم تیم`
    );
  }

  const qWord =
    stats.rate >= 95
      ? 'مثال‌زدنی است'
      : stats.rate >= 85
      ? 'بسیار خوب است'
      : stats.rate >= cur.req.rate
      ? 'قابل‌قبول است'
      : 'کمتر از حد انتظار رنک فعلی است';
  L.push(`\nکیفیت تیکت‌های رسیدگی‌شده ${toFa(stats.rate)} از ۱۰۰ بود که ${qWord}.`);

  const entries = Object.entries(res.ratios).sort((a, b) => b[1] - a[1]);
  const [bestK] = entries[0];
  const [worstK, worstR] = entries[entries.length - 1];
  let sw = `نقطه قوت عملکرد شما «${LABELS[bestK]}» بود`;
  if (worstR < 1 && worstK !== bestK) {
    sw += ` و «${LABELS[worstK]}» (${toFa(fmt(worstK, stats[worstK]))} از حداقل ${toFa(fmt(worstK, cur.req[worstK]))}) نیاز به بهبود دارد`;
  }
  L.push(sw + '.');

  // نتیجه‌ی رنک
  if (res.status === 'promote' && res.jump) {
    L.push(
      `\nبه همین دلیل، با توجه به فعالیت چند برابری شما (حداقل ${toFa(JUMP.multiplier)} برابر شرایط رنک‌آپ) و همکاری شما در مدیریت استف‌ها، رنک شما از ${role(cur)} به‌صورت ویژه و مستقیم به ${role(nw)} ارتقا پیدا می‌کند.`
    );
  } else if (res.status === 'promote') {
    L.push(
      res.steps > 1
        ? `\nبه همین دلیل، با توجه به فعالیت فوق‌العاده‌ی شما، رنک شما از ${role(cur)} به ${role(nw)} (${toFa(res.steps)} پله) ارتقا پیدا می‌کند.`
        : `\nبه همین دلیل، رنک شما از ${role(cur)} به ${role(nw)} پرومووت می‌شود.`
    );
    if (!res.jump && next && next.skip && res.newIdx > idx + 1) {
      L.push(`ℹ️ رنک **${next.name}** مرحله‌ی گذراست و ارتقا مستقیم به **${nw.name}** انجام می‌شود.`);
    }
    if (res.bonus) {
      L.push('🏆 شما **نفر اول فعالیت کل تیم** در این دوره بودید؛ به همین دلیل یک پله رنک‌آپ اضافه‌ی ویژه هم به شما تعلق گرفت.');
    }
  } else if (res.status === 'demote') {
    L.push(`\nبه همین دلیل، رنک شما از ${role(cur)} به ${role(nw)} تنزل پیدا می‌کند.`);
  } else if (res.status === 'warn') {
    L.push(
      idx === 0
        ? `\n⚠️ شرایط ${role(cur)} کامل نیست و این پایین‌ترین رنک است. دوره‌ی بعد باید جبران شود، در غیر این‌صورت وضعیت حضور شما در استف بررسی می‌شود.`
        : `\n⚠️ رنک ${role(cur)} فعلاً حفظ شد ولی این یک هشدار است؛ اگر در دوره‌ی بعد هم تکرار شود تنزل رنک انجام می‌شود.`
    );
  } else {
    let msg = `\nرنک شما (${role(cur)}) بدون تغییر باقی می‌ماند.`;
    if (next && !res.blocked) {
      const gaps = Object.entries(ratios(stats, next.req))
        .filter(([, r]) => r < 1)
        .map(([k]) => `${LABELS[k]} (حداقل ${toFa(fmt(k, next.req[k]))})`);
      if (gaps.length) msg += ` برای ارتقا به **${next.name}** باید در این موارد بهتر شوید: ${gaps.join('، ')}.`;
    } else if (!next) {
      msg += ' شما در بالاترین رنک قرار دارید.';
    }
    L.push(msg);
  }

  if (team?.isTop && !res.bonus) {
    L.push('\n🏆 شما نفر اول فعالیت کل تیم در این دوره بودید. پله‌ی اضافه‌ی ویژه فقط همراه با ارتقای اصلی (و بدون مانع شرط ویژه) اعمال می‌شود.');
  }

  if (res.blocked) {
    const b = res.blocked;
    const bn = RANKS[b.idx].name;
    if (b.reason === 'help') {
      L.push(
        `\n🔒 **شرط ویژه:** ارتقا از **${bn}** به رنک‌های بالاتر (Admin به بعد) فقط با فعال بودن گزینه‌ی «کمک به مدیریت استف‌ها» ممکن است. این گزینه برای شما در این دوره ثبت نشده بود، بنابراین با وجود کامل بودن بقیه‌ی شرایط، ارتقا بیشتر انجام نشد.` +
          '\n**راهکار:** کمک به مدیریت استف‌ها یعنی راهنمایی و آموزش اعضای جدید، نظارت بر عملکرد آن‌ها و مشارکت فعال در تصمیم‌گیری‌های گروهی.'
      );
    } else {
      const min = RANKS[b.idx].gate.minRate;
      const diff = Math.round((min - stats.rate) * 10) / 10;
      L.push(
        `\n🔒 **شرط ویژه‌ی رنک‌های ارشد:** برای ارتقا از **${bn}** علاوه بر شرایط عادی، کیفیت تیکت باید حداقل **${toFa(min)} از ۱۰۰** باشد. ` +
          `کیفیت تیکت این دوره **${toFa(stats.rate)}** بود و **${toFa(diff)} امتیاز** تا حد لازم فاصله دارد؛ بقیه‌ی شرایط ارتقا کامل بود و فقط همین مورد جلوی ارتقا را گرفت.` +
          '\n**راهکار:** پاسخ کامل‌تر و دقیق‌تر به تیکت‌ها، رعایت لحن و قوانین، حل کامل مشکل بازیکن قبل از بستن تیکت و پیگیری تیکت‌های باز.'
      );
    }
  }

  if (res.status === 'promote') {
    L.push('\nامیدواریم این ارتقای رنک فرصتی برای پررنگ‌تر شدن نقش شما در تیم، مشارکت بیشتر در مسئولیت‌های مشترک و ادامه‌ی فعالیت با همین کیفیت باشد.');
  } else if (res.status === 'stay') {
    L.push('\nامیدواریم در دوره‌ی آینده نیز شاهد همین سطح از فعالیت و کیفیت از سمت شما باشیم.');
  } else {
    L.push('\nامیدواریم در دوره‌ی آینده شاهد بهبود فعالیت و کیفیت کار شما باشیم.');
  }
  return L.join('\n');
}

const TIPS = {
  ticket: 'تیکت‌های بیشتری رسیدگی کن و تیکت‌های باز رو زودتر پیگیری کن.',
  punish: 'توی گشت‌ها فعال‌تر باش و تخلف‌ها رو با مدرک کامل ثبت کن.',
  playtime: 'ساعت آنلاین بودنت رو بالا ببر و حضورت رو توی ساعات شلوغ سرور منظم‌تر کن.',
  rate: 'پاسخ‌ها رو کامل‌تر و محترمانه‌تر بنویس و مشکل بازیکن رو کامل حل کن، قبل از اینکه تیکت رو ببندی.',
};

// پیام خصوصی هر استف: نقاط قوت، ضعف و راهکار
function personalText(idx, stats, res, team, name) {
  const cur = RANKS[idx];
  const after = RANKS[res.newIdx];
  const nextAfter = nextRank(res.newIdx);
  const keys = ['ticket', 'punish', 'playtime', 'rate'];
  const L = [`سلام ${name} 👋`, 'این گزارش شخصی و خصوصی عملکرد شما در این دوره است.', ''];

  L.push(`**📊 عملکرد شما نسبت به حداقل‌های رنک ${cur.name}**`);
  for (const k of keys) {
    const ok = stats[k] >= cur.req[k];
    L.push(`${ok ? '✅' : '❌'} ${LABELS[k]}: ${toFa(fmt(k, stats[k]))} (حداقل ${toFa(fmt(k, cur.req[k]))})`);
  }
  if (team) {
    L.push(
      '',
      `🏅 جایگاه شما در تیم: تیکت رتبه ${toFa(team.rank.ticket)}، مجازات رتبه ${toFa(team.rank.punish)}، پلی‌تایم رتبه ${toFa(team.rank.playtime)} (از ${toFa(team.n)} نفر)`
    );
  }

  const strong = keys.filter((k) => res.ratios[k] >= 1.2).map((k) => LABELS[k]);
  const weak = keys.filter((k) => res.ratios[k] < 1);
  L.push('', '**💪 نقاط قوت**', strong.length ? strong.map((s) => `• ${s}`).join('\n') : '• این دوره مورد برجسته‌ای نداشتی؛ ولی ادامه بده!');

  L.push('', '**⚠️ نقاط ضعف و راهکار**');
  if (!weak.length) {
    L.push('• همه‌ی حداقل‌های رنک فعلی رو کامل کردی. 👏');
  } else {
    for (const k of weak) {
      const gap = Math.round((cur.req[k] - stats[k]) * 10) / 10;
      L.push(`• ${LABELS[k]}: ${toFa(gap)} واحد کمتر از حداقل. ${TIPS[k]}`);
    }
  }

  L.push('', '**🎯 هدف برای دوره‌ی بعد**');
  if (nextAfter) {
    const gaps = keys
      .filter((k) => stats[k] < nextAfter.req[k])
      .map((k) => `• ${LABELS[k]}: حداقل ${toFa(fmt(k, nextAfter.req[k]))} (کمبود ${toFa(Math.round((nextAfter.req[k] - stats[k]) * 10) / 10)})`);
    L.push(
      gaps.length
        ? `برای ارتقا از **${after.name}** به **${nextAfter.name}**:\n${gaps.join('\n')}`
        : `شرایط آماری ارتقا به **${nextAfter.name}** رو داری؛ همین سطح رو حفظ کن.`
    );
    if (after.gate?.helpStaff && !stats.help) L.push('• برای ادامه‌ی ارتقا باید «کمک به مدیریت استف‌ها» برات ثبت بشه.');
    if (after.gate?.minRate && stats.rate < after.gate.minRate) L.push(`• کیفیت تیکت باید حداقل ${toFa(after.gate.minRate)} از ۱۰۰ باشه.`);
  } else {
    L.push('شما در بالاترین رنک هستید؛ فقط کیفیت و فعالیت رو حفظ کنید.');
  }

  const result =
    res.status === 'promote'
      ? `📈 رنک شما از **${cur.name}** به **${after.name}** ارتقا پیدا کرد.`
      : res.status === 'demote'
      ? `📉 رنک شما از **${cur.name}** به **${after.name}** تنزل پیدا کرد.`
      : res.status === 'warn'
      ? `⚠️ رنک **${cur.name}** فعلاً حفظ شد ولی این یک هشدار بود.`
      : `➖ رنک **${cur.name}** بدون تغییر ماند.`;
  L.push('', result);
  return L.join('\n');
}

// نتیجه‌گیری پایان گزارش: وضعیت کلی تیم و تشکر
function buildSummary(items, month) {
  const n = items.length;
  const c = { promote: 0, demote: 0, warn: 0, stay: 0 };
  items.forEach((i) => c[i.status]++);
  const avg = items.reduce((s, i) => s + i.score, 0) / n;
  const avgRate = Math.round((items.reduce((s, i) => s + i.rec.rate, 0) / n) * 10) / 10;
  const tot = (k) => items.reduce((s, i) => s + i.rec[k], 0);
  const top = items.find((i) => i.isTop) || [...items].sort((a, b) => b.score - a.score)[0];

  let mood, color;
  if (avg >= 1.1) {
    mood = 'اوضاع تیم در این دوره بسیار عالی بود. اعضای استف نه‌تنها شرایط رنک‌های خود را کامل کردند، بلکه به‌طور میانگین بالاتر از انتظار عمل کردند.';
    color = 0x2ecc71;
  } else if (avg >= 1) {
    mood = 'اوضاع تیم در این دوره خوب و باثبات بود و اکثر اعضا شرایط رنک خود را حفظ کردند.';
    color = 0x3498db;
  } else if (avg >= 0.8) {
    mood = 'اوضاع تیم در این دوره متوسط بود. بعضی اعضا عالی عمل کردند ولی در مجموع هنوز جای رشد و بهبود وجود دارد.';
    color = 0xf39c12;
  } else {
    mood = 'اوضاع تیم در این دوره ضعیف‌تر از انتظار بود و فعالیت کلی استف نیاز به بهبود جدی دارد.';
    color = 0xe74c3c;
  }

  const text = [
    `**نتیجه‌گیری گزارش ${toFa(month)}**`,
    '',
    mood,
    '',
    `• ارتقا: ${toFa(c.promote)} نفر | بدون تغییر: ${toFa(c.stay)} نفر | هشدار: ${toFa(c.warn)} نفر | تنزل: ${toFa(c.demote)} نفر`,
    `• میانگین کیفیت تیکت تیم: ${toFa(avgRate)} از ۱۰۰`,
    top ? `• 🏆 نفر اول فعالیت تیم: <@${top.userId}>` : '',
    '',
    'از همه‌ی اعضای استف برای وقتی که گذاشتند، پاسخگویی به بازیکنان و تلاش برای نظم و کیفیت سرور صمیمانه سپاسگزاریم. وجود شما باعث رشد و پیشرفت VantaMC است و امیدواریم در دوره‌ی آینده هم این همراهی ادامه پیدا کند.',
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n');

  return {
    text,
    color,
    fields: [
      { name: '🎫 کل تیکت‌ها', value: toFa(tot('ticket')), inline: true },
      { name: '🔨 کل مجازات‌ها', value: toFa(tot('punish')), inline: true },
      { name: '⏱️ کل پلی‌تایم', value: `${toFa(Math.round(tot('playtime') * 10) / 10)} ساعت`, inline: true },
    ],
  };
}

module.exports = { evaluate, applyTopBonus, personalText, describe, teamStats, buildSummary, toFa, LABELS, fmt };
