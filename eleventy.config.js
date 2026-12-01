module.exports = function (eleventyConfig) {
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

  eleventyConfig.addFilter("formatEventTime", (event) => {
    const startTime = event.startTime || event.start_time;
    const endTime = event.endTime || event.end_time;
    const endDate = event.endDate || event.end_date;
    if (endDate) {
      const startParts = event.date.split("-");
      const endParts = endDate.split("-");
      const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      const startMonth = months[parseInt(startParts[1]) - 1];
      const endMonth = months[parseInt(endParts[1]) - 1];
      return `${startMonth} ${parseInt(startParts[2])} ${startTime} – ${endMonth} ${parseInt(endParts[2])} ${endTime}`;
    }
    return `${startTime} – ${endTime}`;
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
