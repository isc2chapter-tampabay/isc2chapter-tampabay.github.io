# ISC2 Tampa Bay Chapter Website

Shared instructions for all coding agents. `README.md` covers setup, secrets, and admin access for people.

## Commands

- `npm run serve`: dev server with live reload (static pages and fallback data only, no API)
- `npm run build`: build into `_site/`
- `npx @11ty/eleventy --dryrun`: validate templates without writing output
- `API_URL=https://isc2-tampa-bay-chapter.pages.dev npm run build`: build with live content
- `npx wrangler d1 execute isc2-tampa-db --local --file=schema.sql`, then `npm run build && npx wrangler pages dev`: run the API and `/admin` locally

Run `npm test` for security and behavior regressions. Browser checks require `PLAYWRIGHT_MODULE` pointing to an installed Playwright. There is no linter. CI uses Node 24; Wrangler needs Node 22.12 or later.

## Architecture

Eleventy v3 (Nunjucks, plain CSS) builds static pages. Cloudflare Pages Functions in `functions/` serve `/api/*` and `/uploads/*`, backed by D1 (`isc2-tampa-db`) and R2 (`isc2-tampa-uploads`).

**Content has two sources.** Events, presentations, sponsors, updates, and volunteer roles live in D1 and are edited in `/admin`. Leadership, navigation, and site settings are `src/_data/*.json`. `src/_fallbacks/*.json` is used only when `API_URL` is unset at build (configured API failures stop the build), so editing it does not change the live site.

**D1 content is rendered twice.** The `src/_data/*.js` loaders fetch `/api/*` at build time for the Nunjucks templates, then `src/js/dynamic.js` re-fetches and re-renders in the browser. Change markup and formatting in both places. The date, time, and cost filters in `eleventy.config.js` have matching functions in `dynamic.js`.

**Field names change case.** D1 and the API use snake_case. `src/_data/events.js` maps events to camelCase through an explicit list, so a field missing from that list never reaches the templates. A new event field usually touches `schema.sql`, a migration, `functions/api/events.js`, `src/_data/events.js`, the templates, `dynamic.js`, and `src/admin/`.

**Auth denies by default.** `functions/_middleware.js` requires a Cloudflare Access token for every write, `/admin`, and any `/api` route not listed as public. A new public endpoint must have its lowercase path added to `PUBLIC_GET_ROUTES` or `PUBLIC_POST_ROUTES`. `?all=...` on an API route is admin-only. Public form endpoints must verify Turnstile themselves.

**Hidden events must stay private.** Any public query on events, or on data linked to them, must exclude `hidden = 1`. Only admin requests with `?all=1` may include them.

## Database changes

- Add a numbered file in `migrations/` and make the same change in `schema.sql`.
- Migrations are not applied automatically. Apply them to remote D1 before deploying code that depends on them: `npx wrangler d1 migrations apply isc2-tampa-db --remote`. This changes the live database, so get approval first.
- Do not apply a migration with `d1 execute`. It skips the `d1_migrations` history table, so `migrations apply` later re-runs that migration and fails.
- Data loads (such as a batch of events) go in `seeds/`, which is gitignored because this repo is public. Load them with `npx wrangler d1 execute isc2-tampa-db --remote --file=seeds/<file>.sql`, and mark draft rows `hidden = 1`.

## Deployment

Pushing to `main` deploys to production through `.github/workflows/deploy.yml` (Cloudflare Pages project `isc2-tampa-bay-chapter`, domain `isc2chapter-tampabay.org`). Do not push to `main` without approval.

Pushing to the `preview` branch deploys a preview at `preview.isc2chapter-tampabay.org`, which is limited to chapter admins by Cloudflare Access. The preview uses the live D1 database and R2 bucket, so admin edits made there change the live site, and migrations must still be applied to the live database first. The preview environment has no Discord, Turnstile, or Mailchimp secrets, so Discord posts and public forms are disabled there.

## Conventions

- **Never add AI attribution or authorship lines** anywhere: no `Co-Authored-By` trailers, "Generated with Claude Code" (or similar) lines, or AI author credits in commit messages, PR titles or descriptions, issues, code, comments, or documentation.
- **Never use em dashes (`—` or `&mdash;`)** in site copy, UI labels, comments, documentation, or responses. Use commas, periods, colons, parentheses, or hyphens instead.
- Dates are `YYYY-MM-DD`. Event times are `h:MM AM/PM`, or `TBA` when unknown.
- Event `type` is `chapter`, `community`, or `holiday`. `start_time`, `end_time`, and `location` are required (the API stores `TBA` if blank).
- New pages are `src/{page}/index.njk` with `title`, `description`, and `layout` front matter. Use `base.njk`.
- Styles use the custom properties in `src/css/style.css` and must work in light and dark themes (`data-theme`).
- After changing site CSS or JS, bump the `?v=` value in `src/_includes/base.njk`. After changing `src/admin/admin.js` or `admin.css`, bump the `?v=` value in `src/admin/index.html`.
- Images go in `src/images/`. Leadership photos are named `firstname-lastname.jpg`.

## Site decisions

Choices the chapter has already made. Keep them unless asked to change them.

- **Layout:** no left-hand menu or side rail. The home page hero is the next chapter meeting, and the page keeps scrollable "about us" content (meeting format, what to expect) so newcomers learn without clicking away.
- **Theme:** professional with a geeky, security-nerd personality (the Cmd+K palette and terminal easter egg are intentional). Light mode is the default, with a toggle for dark.
- **Membership pitch:** dues are $20/yr, and guests and first-timers are welcome to attend before joining.
- **Chapter facts:** founded in 2011 as the first ISC2 chapter ever created. The chapter is the official host of BSides Tampa. Always use the full name "BSides Tampa", never just "BSides".
- **Programs not yet running:** mentorship and study groups are collecting interest, not active. Keep their "Gauging Interest" labels so visitors are not misled.
- **Talk submissions:** the chapter plans to take them through Sessionize. Do not build submission or review features on the site.
- **Removed pages:** the scholarship page no longer exists. Do not bring it back.
- **Community events:** events from other groups use `type: community` and `is_external`, with `host_org` naming the hosting group.

## Do not edit

- `package-lock.json` (managed by npm)
- `src/CNAME` (custom domain)
- `_site/` (build output)
