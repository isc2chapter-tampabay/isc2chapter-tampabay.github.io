# Agent Guidelines - ISC2 Tampa Bay Chapter Website

## Writing & Style Rules
- **Never use em dashes (`—` or `&mdash;`)** anywhere in site copy, UI labels, comments, documentation, or responses. Use commas, periods, colons, parentheses, or hyphens instead.

## Architecture Notes
- **Eleventy v3** static site generator with Nunjucks templates, deployed to **Cloudflare Pages** (`isc2-tampa-bay-chapter`).
- **Cloudflare D1** (`isc2-tampa-db`) stores `events`, `presentations` (linked via `event_id`), `sponsors` + `event_sponsors`, and `updates` (general updates and critical announcements).
- **Cloudflare R2** (`isc2-tampa-uploads`) stores uploaded files (event flyers, speaker headshots, sponsor logos, slide decks) served via `/uploads/*`.
- Manage content via `/admin` (Cloudflare Access protected). `src/_fallbacks/*.json` files are local/build fallbacks only when `API_URL` is unreachable.
