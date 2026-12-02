module.exports = function (eleventyConfig) {
  eleventyConfig.addFilter("registration", require("./src/js/event-policy.js").registration);
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/images");
  eleventyConfig.addPassthroughCopy("src/CNAME");
  eleventyConfig.addPassthroughCopy("src/favicon.svg");
  eleventyConfig.addPassthroughCopy("src/files");
  eleventyConfig.addPassthroughCopy("src/resources/slides");
  eleventyConfig.addPassthroughCopy("src/resources/headshots");
  eleventyConfig.addPassthroughCopy("src/admin");
  eleventyConfig.addPassthroughCopy("src/js");

  // Sort events chronologically (earliest first)
  // Short preview for the home page; the full text lives on the events page
  function excerpt(text, max = 140) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max + 1);
    const at = cut.lastIndexOf(" ");
    return cut.slice(0, at > max * 0.6 ? at : max).replace(/[\s,;:.!?-]+$/, "") + "\u2026";
  }
  eleventyConfig.addFilter("excerpt", excerpt);

  eleventyConfig.addFilter("sortByDate", (events) => {
    return [...(events || [])].sort((a, b) => a.date.localeCompare(b.date));
  });

  // Date filters for events
  eleventyConfig.addFilter("isFuture", (dateStr) => {
    if (!dateStr) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const parts = dateStr.split("-");
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date >= today;
  });

  // Show presentation on /resources/ if date is today/past OR if slides/video exist
  eleventyConfig.addFilter("isPublishedResource", (pres) => {
    if (!pres) return false;
    if (pres.slides || pres.video) return true;
    if (!pres.date) return false;
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const parts = pres.date.split("-");
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date <= today;
  });

  eleventyConfig.addFilter("filterPublishedResources", (items) => {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    return (items || []).filter((pres) => {
      if (pres.slides || pres.video) return true;
      if (!pres.date) return false;
      const parts = pres.date.split("-");
      const date = new Date(parts[0], parts[1] - 1, parts[2]);
      return date <= today;
    });
  });

  eleventyConfig.addFilter("dateMonth", (dateStr) => {
    const months = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
    const parts = dateStr.split("-");
    return months[parseInt(parts[1]) - 1];
  });

  eleventyConfig.addFilter("dateDay", (dateStr) => {
    const parts = dateStr.split("-");
    return parseInt(parts[2]);
  });

  eleventyConfig.addFilter("dateDayOfWeek", (dateStr) => {
    const days = ["SUN","MON","TUE","WED","THU","FRI","SAT"];
    const parts = dateStr.split("-");
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return days[date.getDay()];
  });

  eleventyConfig.addFilter("dateYear", (dateStr) => {
    return dateStr.split("-")[0];
  });

  eleventyConfig.addFilter("uniqueYears", (items) => {
    const years = [...new Set((items || []).map((item) => item.date.split("-")[0]))];
    return years.sort().reverse();
  });

  eleventyConfig.addFilter("uniqueTags", (items) => {
    const tagSet = new Set();
    for (const item of items || []) {
      for (const t of item.tags || []) {
        if (t) tagSet.add(t);
      }
    }
    return [...tagSet].sort((a, b) => a.localeCompare(b));
  });

  eleventyConfig.addFilter("dateFormatLong", (dateStr) => {
    const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const parts = dateStr.split("-");
    return `${months[parseInt(parts[1]) - 1]} ${parseInt(parts[2])}, ${parts[0]}`;
  });

  // Keep in sync with formatEventTime / eventCost in src/js/dynamic.js
  eleventyConfig.addFilter("formatEventTime", (event) => {
    const known = (t) => (/^\d/.test(t || "") ? t : "");
    const startTime = known(event.startTime || event.start_time);
    const endTime = known(event.endTime || event.end_time);
    const endDate = event.endDate || event.end_date;
    if (endDate) {
      const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      const day = (d) => `${months[parseInt(d.split("-")[1], 10) - 1]} ${parseInt(d.split("-")[2], 10)}`;
      const range = `${`${day(event.date)} ${startTime}`.trim()} – ${`${day(endDate)} ${endTime}`.trim()}`;
      return startTime || endTime ? range : `${range} · Times TBA`;
    }
    if (startTime && endTime) return `${startTime} – ${endTime}`;
    return startTime ? `Starts ${startTime}` : "Time TBA";
  });

  eleventyConfig.addFilter("eventCost", (event) => {
    const cost = (event.cost || "").trim();
    if (!cost || /^(unknown|tba|tbd)\b/i.test(cost)) return { kind: "unknown", label: "Cost unknown: check with host" };
    if (/^var(ies|ied|iable)\b/i.test(cost)) return { kind: "varies", label: `Cost ${cost.charAt(0).toLowerCase() + cost.slice(1)}` };
    return /^free\b/i.test(cost)
      ? { kind: "free", label: cost.replace(/^free/i, "FREE") }
      : { kind: "paid", label: `Cost: ${cost}` };
  });

  eleventyConfig.addFilter("eventTypeLabel", (type) => {
    if (type === "holiday") return "Holiday Meeting";
    if (type === "community") return "Community Event";
    return "Chapter Meeting";
  });

  eleventyConfig.addFilter("initials", (name) => {
    if (!name) return "TB";
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join("");
  });

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
  };
};
