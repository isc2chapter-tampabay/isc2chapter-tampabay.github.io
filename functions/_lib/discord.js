// Posts an event summary to a Discord channel through an incoming webhook.
// Requires the DISCORD_WEBHOOK_URL secret on the Cloudflare Pages project.

const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TIME_RE = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i;

const clip = (text, max) => {
  const s = String(text || "").trim();
  return s.length > max ? s.slice(0, max - 3).trimEnd() + "..." : s;
};
// Escape Discord markdown in admin-entered text so names cannot break links or formatting
const plain = (text) => String(text || "").trim().replace(/([\\*_`~|[\]<>])/g, "\\$1");
const known = (t) => (TIME_RE.test(String(t || "").trim()) ? String(t).trim() : "");

function shortDate(dateStr, withYear) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return String(dateStr || "");
  const day = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${day}, ${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ""}`;
}

// Unix seconds for an Eastern wall-clock time, for Discord's relative "in 3 days" timestamp
function easternUnix(dateStr, timeStr) {
  const [y, mo, d] = String(dateStr).split("-").map(Number);
  const m = String(timeStr || "").trim().match(TIME_RE);
  if (!y || !m) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  const wall = Date.UTC(y, mo - 1, d, h, Number(m[2] || 0));
  const offsetAt = (ms) => {
    const p = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    }).formatToParts(new Date(ms)).forEach((x) => { p[x.type] = Number(x.value); });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
  };
  return Math.round((wall - offsetAt(wall - offsetAt(wall))) / 1000);
}

function whenLine(ev) {
  const st = known(ev.start_time);
  const et = known(ev.end_time);
  let text;
  if (ev.end_date && ev.end_date !== ev.date) {
    const sameYear = ev.end_date.slice(0, 4) === ev.date.slice(0, 4);
    text = `${shortDate(ev.date, !sameYear)}${st ? ` ${st}` : ""} - ${shortDate(ev.end_date, true)}${et ? ` ${et}` : ""}`;
    text += st || et ? " ET" : " (times TBA)";
  } else {
    const times = st && et ? `${st} - ${et} ET` : st ? `${st} ET` : "time TBA";
    text = `${shortDate(ev.date, true)} · ${times}`;
  }
  const unix = st ? easternUnix(ev.date, st) : null;
  return `**${text}**${unix ? ` (<t:${unix}:R>)` : ""}`;
}

function costText(cost) {
  const c = String(cost || "").trim();
  if (!c || /^(unknown|tba|tbd)\b/i.test(c)) return "Cost unknown, check with host";
  return /^free\b/i.test(c) ? c.replace(/^free/i, "Free") : c;
}

function absolute(url, origin) {
  if (!url) return null;
  try {
    const u = new URL(url, origin);
    // Parentheses would end a Discord markdown link early
    return u.protocol === "https:" || u.protocol === "http:" ? u.href.replace(/\(/g, "%28").replace(/\)/g, "%29") : null;
  } catch {
    return null;
  }
}

// First sentence if it is short enough, otherwise a clipped preview
function shortSummary(text, max = 140) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const first = t.match(/^.+?[.!?](?=\s|$)/);
  return first && first[0].length <= max ? first[0] : clip(t, max);
}

const link = (label, url) => (url ? `[${plain(label)}](${url})` : plain(label));

export function buildEventMessage(ev, origin) {
  const isExt = Boolean(ev.is_external);
  const eventsPage = isExt ? `${origin}/events/community/` : `${origin}/events/`;
  const location = String(ev.location || "").trim();
  const mapUrl = location && !/^tba\b/i.test(location)
    ? absolute(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`)
    : null;

  // Key facts first as short icon lines, so the date and place lead on a phone
  const facts = [
    `🗓️ ${whenLine(ev)}`,
    `📍 ${link(location || "Location TBA", mapUrl)}`,
  ];
  if (ev.parking_info) facts.push(`🅿️ ${plain(clip(ev.parking_info, 200))}`);
  if (isExt) {
    facts.push(`🏢 Hosted by ${plain(ev.host_org) || "a community partner"}`);
    facts.push(`💵 ${plain(costText(ev.cost))}`);
  } else {
    facts.push(ev.members_only ? "🔒 **Members only**" : "🎟️ **Free** for members and guests");
    if (ev.cpe_credits) facts.push(`🎓 ${plain(ev.cpe_credits)}`);
  }
  if (ev.food) facts.push(`🍽️ ${plain(clip(ev.food, 200))}`);

  const register = isExt ? absolute(ev.register_url || ev.url, origin) : null;
  const cta = isExt
    ? (register ? `**[Register with the host](${register})**` : `**[Details](${eventsPage})**`)
    : (ev.rsvp_enabled ? `**[RSVP on our site](${eventsPage})**` : `**[Details](${eventsPage})**`);

  const description = [facts.join("\n"), shortSummary(ev.description), cta].filter(Boolean).join("\n\n");

  const fields = [];
  const speakers = (ev.presentations || []).filter((p) => p && p.title);
  if (speakers.length) {
    fields.push({
      name: speakers.length === 1 ? "Speaker" : "Speakers",
      value: clip(speakers.map((p) => {
        const role = plain(p.speaker_role);
        return `**${plain(p.speaker) || "TBA"}**${role ? `, ${role}` : ""}\n${plain(p.title)}`;
      }).join("\n\n"), 1024),
    });
  }
  const sponsors = (ev.sponsors || []).filter((sp) => sp && sp.name);
  if (sponsors.length) {
    fields.push({
      name: "Thanks to our sponsors",
      value: clip(sponsors.map((sp) => link(sp.name, absolute(sp.url, origin))).join(" · "), 1024),
    });
  }

  const image = absolute(ev.image, origin);
  return {
    username: "ISC2 Tampa Bay Events",
    // Event text comes from admins, but never let it ping @everyone, roles, or users
    allowed_mentions: { parse: [] },
    content: isExt ? "New community event on our calendar" : "New chapter event",
    embeds: [{
      title: clip(ev.title, 256),
      url: absolute(isExt ? ev.url : null, origin) || eventsPage,
      description: clip(description, 4096),
      color: isExt ? 0xd97706 : 0x3f8f29,
      fields,
      thumbnail: image ? { url: image } : undefined,
      footer: isExt
        ? { text: "Not an ISC2 Tampa Bay event. Listed for awareness only, not an endorsement." }
        : { text: ev.members_only ? "ISC2 Tampa Bay Chapter · Members only" : "ISC2 Tampa Bay Chapter · Members and guests welcome" },
    }],
  };
}

// Every configured channel: DISCORD_WEBHOOK_URL and DISCORD_WEBHOOK_URL_2,
// each of which may also hold several URLs separated by commas or spaces
function discordWebhooks(env) {
  const urls = [env.DISCORD_WEBHOOK_URL, env.DISCORD_WEBHOOK_URL_2]
    .flatMap((v) => String(v || "").split(/[\s,]+/))
    .filter((u) => WEBHOOK_RE.test(u));
  return [...new Set(urls)];
}

async function sendToWebhook(webhook, body) {
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Returns "posted" (every channel), "partial" (some), "failed" (none),
// "not_configured" or "hidden"
export async function postEventToDiscord(env, ev, origin) {
  if (!ev || ev.hidden) return "hidden";
  const webhooks = discordWebhooks(env);
  if (!webhooks.length) return "not_configured";
  const body = JSON.stringify(buildEventMessage(ev, origin));
  const results = await Promise.all(webhooks.map((w) => sendToWebhook(w, body)));
  const sent = results.filter(Boolean).length;
  if (sent === results.length) return "posted";
  return sent ? "partial" : "failed";
}

// Private officer alert for a new sponsor inquiry. Only the organization and
// tier are sent; contact details stay in admin. Uses its own webhook so it can
// never reach the public announcement channels. Never throws.
export async function notifyOfficersOfSponsorInquiry(env, { company, tier }, origin) {
  const webhook = String(env.OFFICER_DISCORD_WEBHOOK_URL || "").trim();
  if (!WEBHOOK_RE.test(webhook)) return "not_configured";
  const tierLabel = { sustaining: "Sustaining Partner", supporter: "Supporter", not_sure: "Not sure yet" }[tier] || "Not sure yet";
  const body = JSON.stringify({
    username: "ISC2 Tampa Bay Website",
    allowed_mentions: { parse: [] },
    content: `New sponsor inquiry from **${plain(clip(company, 120))}** (${tierLabel}). [Open Sponsor Inquiries in admin](${origin}/admin/)`,
  });
  return (await sendToWebhook(webhook, body)) ? "posted" : "failed";
}
