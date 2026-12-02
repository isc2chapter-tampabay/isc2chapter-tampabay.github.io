export const PUBLIC_UPDATE_WHERE = `published = 1
  AND (expires_at IS NULL OR expires_at = '' OR expires_at >= date('now'))
  AND (event_id IS NULL OR event_id IN (SELECT id FROM events WHERE hidden = 0))`;

export async function publicContentIds(DB) {
  if (!DB) throw new Error('Live content database is unavailable.');
  const [events, presentations, updates] = await Promise.all([
    DB.prepare('SELECT id FROM events WHERE hidden = 0').all(),
    DB.prepare(`SELECT id FROM presentations WHERE hidden = 0
      AND (event_id IS NULL OR event_id IN (SELECT id FROM events WHERE hidden = 0))`).all(),
    DB.prepare(`SELECT id FROM updates WHERE ${PUBLIC_UPDATE_WHERE}`).all(),
  ]);
  return {
    event: new Set(events.results.map((row) => row.id)),
    presentation: new Set(presentations.results.map((row) => row.id)),
    update: new Set(updates.results.map((row) => row.id)),
  };
}

export function filterPublicHtml(response, ids) {
  const rewriter = new HTMLRewriter();
  for (const kind of ['event', 'presentation', 'update']) {
    const attribute = `data-content-${kind}`;
    rewriter.on(`[${attribute}]`, {
      element(element) {
        if (!ids[kind].has(element.getAttribute(attribute))) element.remove();
      },
    });
  }
  return rewriter.transform(response);
}
