// Subscribable iCalendar (.ics) feed of all ISC2 Tampa Bay Chapter events

function parse12HourTime(timeStr) {
  const m = String(timeStr || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return { hours: 10, minutes: 0 };
  let hours = parseInt(m[1], 10);
  const minutes = parseInt(m[2], 10);
  const mer = m[3].toUpperCase();
  if (mer === "PM" && hours !== 12) hours += 12;
  if (mer === "AM" && hours === 12) hours = 0;
  return { hours, minutes };
}

function toIcsLocal(dateStr, timeStr) {
  const [y, mo, d] = String(dateStr).split("-");
  const { hours, minutes } = parse12HourTime(timeStr);
  const pad = (n) => String(n).padStart(2, "0");
  return `${y}${mo}${d}T${pad(hours)}${pad(minutes)}00`;
}

function icsEscape(str) {
  return String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export async function onRequestGet(context) {
  const { DB } = context.env;
  const { results: events } = await DB.prepare(
    "SELECT * FROM events ORDER BY date ASC"
  ).all();

  const nowUtc = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ISC2 Tampa Bay Chapter//Events Calendar//EN",
    "X-WR-CALNAME:ISC2 Tampa Bay Chapter Events",
    "X-WR-TIMEZONE:America/New_York",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH"
  ];

  for (const ev of events || []) {
    if (!ev.date || !ev.title) continue;
    const start = toIcsLocal(ev.date, ev.start_time);
    const end = toIcsLocal(ev.end_date || ev.date, ev.end_time);
    const summary = ev.is_external
      ? `[Community${ev.host_org ? " - " + ev.host_org : ""}] ${ev.title}`
      : ev.title;
    const descParts = [];
    if (ev.is_external) {
      descParts.push(
        ev.host_org
          ? `Community event hosted by ${ev.host_org} (not an official ISC2 Tampa Bay Chapter event).`
          : "Community event (not an official ISC2 Tampa Bay Chapter event)."
      );
    }
    if (ev.description) descParts.push(ev.description);

    lines.push(
      "BEGIN:VEVENT",
      `UID:${ev.id}@isc2chapter-tampabay.org`,
      `DTSTAMP:${nowUtc}`,
      `DTSTART;TZID=America/New_York:${start}`,
      `DTEND;TZID=America/New_York:${end}`,
      `SUMMARY:${icsEscape(summary)}`,
      `LOCATION:${icsEscape(ev.location || "")}`,
      `DESCRIPTION:${icsEscape(descParts.join("\n\n"))}`,
      ...(ev.url ? [`URL:${ev.url}`] : []),
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");

  return new Response(lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="isc2-tampa-bay-events.ics"',
      "Cache-Control": "public, max-age=1800"
    }
  });
}
