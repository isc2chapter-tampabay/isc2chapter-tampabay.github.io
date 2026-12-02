// Posts an event summary to a Discord channel through an incoming webhook.
// Requires the DISCORD_WEBHOOK_URL secret on the Cloudflare Pages project.

const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const clip = (text, max) => {
  const s = String(text || "").trim();
  return s.length > max ? s.slice(0, max - 3).trimEnd() + "..." : s;
};
const known = (t) => (/^\d/.test(t || "") ? t : "");

function longDate(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return String(dateStr || "");
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[day]}, ${MONTHS[m - 1]} ${d}, ${y}`;
}

function whenText(ev) {
  const st = known(ev.start_time);
  const et = known(ev.end_time);
  if (ev.end_date && ev.end_date !== ev.date) {
    const start = `${longDate(ev.date)}${st ? `, ${st}` : ""}`;
    const end = `${longDate(ev.end_date)}${et ? `, ${et}` : ""}`;
    return `${start} to ${end}${st || et ? "" : " (times TBA)"}`;
  }
  const times = st && et ? `${st} - ${et}` : st ? `starts ${st}` : "time TBA";
  return `${longDate(ev.date)}, ${times}`;
}

function costText(cost) {
  const c = String(cost || "").trim();
  if (!c || /^(unknown|tba|tbd)\b/i.test(c)) return "Unknown, check with host";
  return c;
}

function absolute(url, origin) {
  if (!url) return null;
  try {
    const u = new URL(url, origin);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function buildEventMessage(ev, origin) {
  const isExt = Boolean(ev.is_external);
  const eventsPage = `${origin}/events/`;
  const fields = [
    { name: "When", value: clip(whenText(ev), 1024), inline: false },
    { name: "Where", value: clip(ev.location || "TBA", 1024), inline: false },
  ];
  if (isExt) {
    fields.push({ name: "Hosted by", value: clip(ev.host_org || "Community partner", 1024), inline: true });
    fields.push({ name: "Cost", value: clip(costText(ev.cost), 1024), inline: true });
  } else if (ev.cpe_credits) {
    fields.push({ name: "CPE", value: clip(ev.cpe_credits, 1024), inline: true });
  }
  const speakers = (ev.presentations || [])
    .filter((p) => p && p.title)
    .map((p) => `- ${p.speaker ? `${p.speaker}: ` : ""}${p.title}`);
  if (speakers.length) fields.push({ name: "Speakers", value: clip(speakers.join("\n"), 1024), inline: false });

  const links = [];
  const register = isExt ? absolute(ev.register_url || ev.url, origin) : null;
  if (register) links.push(`[Register with external host](${register})`);
  const details = absolute(ev.url, origin);
  if (details && details !== register) links.push(`[Event page](${details})`);
  links.push(!isExt && ev.rsvp_enabled ? `[RSVP on our site](${eventsPage})` : `[Chapter calendar](${eventsPage})`);
  fields.push({ name: "Links", value: links.join(" | "), inline: false });

  const image = absolute(ev.image, origin);
  return {
    username: "ISC2 Tampa Bay Events",
    // Event text comes from admins, but never let it ping @everyone, roles, or users
    allowed_mentions: { parse: [] },
    content: isExt ? "New community event on the chapter calendar" : "New ISC2 Tampa Bay chapter event",
    embeds: [{
      title: clip(ev.title, 256),
      url: absolute(isExt ? ev.url : null, origin) || eventsPage,
      description: clip(ev.description, 2000) || undefined,
      color: isExt ? 0xd97706 : 0x3f8f29,
      fields,
      thumbnail: image ? { url: image } : undefined,
      footer: isExt
        ? { text: "Not an ISC2 Tampa Bay event. Listed for awareness only, not necessarily an endorsement." }
        : { text: "ISC2 Tampa Bay Chapter" },
    }],
  };
}

// Returns "posted", "hidden", "not_configured", or "failed". Never throws.
export async function postEventToDiscord(env, ev, origin) {
  if (!ev || ev.hidden) return "hidden";
  const webhook = String(env.DISCORD_WEBHOOK_URL || "").trim();
  if (!WEBHOOK_RE.test(webhook)) return "not_configured";
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildEventMessage(ev, origin)),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? "posted" : "failed";
  } catch {
    return "failed";
  }
}
