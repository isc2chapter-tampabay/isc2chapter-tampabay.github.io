# ISC2 Tampa Bay Chapter Website

Source for [isc2chapter-tampabay.org](https://isc2chapter-tampabay.org), the website of the ISC2 Tampa Bay Chapter.

## How it works

- **Pages:** [Eleventy v3](https://www.11ty.dev/) with Nunjucks templates and plain CSS
- **Hosting:** Cloudflare Pages (`isc2-tampa-bay-chapter`)
- **API:** Cloudflare Pages Functions in `functions/`, served at `/api/*`
- **Data:** Cloudflare D1 (`isc2-tampa-db`) for events, presentations, sponsors, updates, RSVPs, mentorship, and volunteers
- **Uploads:** Cloudflare R2 (`isc2-tampa-uploads`), served at `/uploads/*`
- **Forms:** Cloudflare Turnstile for bot checks, Mailchimp for newsletter signups

Content stored in D1 is fetched from the API when the site builds, then refreshed in the browser by `src/js/dynamic.js`. Browser views refresh saved changes without a new deploy. Before serving built HTML, middleware checks current event, presentation, and announcement visibility and removes withdrawn content. HTML is served without shared caching. A content database failure returns 503 instead of potentially exposing stale content.

## Getting started

Use Node.js 24 LTS, as in CI. Wrangler requires at least Node.js 22.12. Regression tests use Node's built-in test runner and SQLite; no linter is configured.

```sh
npm ci
npm run serve
```

This serves the static pages with the fallback data in `src/_fallbacks/`. The API and `/admin` saving do not run in this mode.

| Command | Purpose |
| --- | --- |
| `npm run serve` | Dev server with live reload |
| `npm test` | API, database, export, build-loader and retention regression checks |
| `npm run build` | Build the site into `_site/` |
| `npx @11ty/eleventy --dryrun` | Validate templates without writing output |

To build with live content:

```sh
API_URL=https://isc2-tampa-bay-chapter.pages.dev npm run build
```

To run the API locally against a local D1 database:

```sh
npx wrangler d1 execute isc2-tampa-db --local --file=schema.sql
npm run build
npx wrangler pages dev
```

Admin login is skipped on localhost only, when `CF_ACCESS_TEAM_DOMAIN` is not set.

## Editing content

| What | Where |
| --- | --- |
| Events, presentations, sponsors, updates, volunteer roles | [`/admin`](https://isc2chapter-tampabay.org/admin) |
| Leadership | `src/_data/leadership.json` |
| Navigation | `src/_data/navigation.json` |
| Site name, email, logo, social links | `src/_data/site.json` |
| Page copy | `src/{page}/index.njk` |
| Styles | `src/css/style.css` |

In `/admin`, mark an event **Hidden** to keep a draft or stub off the public site. Hidden events need only a title and date. Use the checkboxes to hide, show, or edit several events at once.

Files in `src/_fallbacks/` are used only when `API_URL` is unset. A configured API that fails, times out, or returns invalid content stops the build. Editing fallbacks does not change live content.

## Admin access

`/admin` is protected by Cloudflare Access, with Google or an emailed one-time code. There are no local passwords. Allowed users are managed in the Cloudflare Zero Trust dashboard, under the `isc2tampaweb` application.

`functions/_middleware.js` denies requests by default. Writes, `/admin`, and any `/api` route not listed as public need a valid Access token. **When you add a public endpoint, add its lowercase path to `PUBLIC_GET_ROUTES` or `PUBLIC_POST_ROUTES` in that file.**

## Configuration

Bindings and non-secret variables are in `wrangler.toml`. These secrets are set on the Cloudflare Pages project:

| Name | Purpose |
| --- | --- |
| `CF_ACCESS_TEAM_DOMAIN` | Cloudflare Access team name |
| `TURNSTILE_SECRET_KEY` | Form bot checks |
| `MAILCHIMP_API_KEY`, `MAILCHIMP_LIST_ID`, `MAILCHIMP_SERVER_PREFIX` | Newsletter signup |
| `DISCORD_WEBHOOK_URL` | Optional. Discord channel webhook used by the "Post this event to the chapter Discord" option in admin |
| `DISCORD_WEBHOOK_URL_2` | Optional. A second Discord channel webhook that receives the same post |
| `OFFICER_DISCORD_WEBHOOK_URL` | Optional. Private officers-only Discord channel webhook. Alerted when a new sponsor inquiry arrives (organization and tier only) |

GitHub Actions also needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Never commit secrets.

If `CF_ACCESS_TEAM_DOMAIN` or `CF_ACCESS_AUD` is missing in a deployed environment, protected routes return 503. If `TURNSTILE_SECRET_KEY` is missing, public forms return 503 in every environment, including preview and localhost. Use Cloudflare test credentials for local form development, never a fail-open bypass. Configure the widget for the hostname where the form runs; the server checks the verification hostname.

Form bodies are limited to 16 KiB. Ten-minute rate limits allow 10 attempts per email and 60 per IP across forms, using keyed hashes rather than raw addresses in the counter table. Counters expire after ten minutes and are purged on subsequent form activity.

Set `sessionizeUrl` in `src/_data/site.json` to the chapter's approved HTTPS Sessionize call URL when ready. Until configured, the CFP page announces that submissions are coming soon and provides a contact link. Stripe remains the source for actual billing terms; verify recurrence and membership dates before adding more specific copy.

## Deployment

Pushing to `main` runs `.github/workflows/deploy.yml`, which builds the site and deploys it to Cloudflare Pages.

Pushing to the `preview` branch deploys the same way to a preview at `preview.isc2chapter-tampabay.org` (chapter admins only, through Cloudflare Access). The preview reads and writes the live database and uploads, so treat edits in its `/admin` as real. Discord posts, RSVP, and newsletter signup are disabled there because the preview environment has none of those secrets.

Database changes are not applied automatically. The full schema is in `schema.sql`, with incremental changes in `migrations/`. Update both when the schema changes, and apply the migration before deploying code that depends on it:

```sh
npx wrangler d1 migrations apply isc2-tampa-db --remote
```

## Contributing

Pushes to `main` go live immediately, so use a branch and pull request for changes that need review. Before opening one, run:

```sh
npm test
npx @11ty/eleventy --dryrun
```

Code and content conventions (dates, event types, images, files not to edit) are in [AGENTS.md](AGENTS.md), which applies to people and coding agents.


## Registration, attendance, and privacy

Public RSVP submissions are create-only: a duplicate email/event pair leaves the original record untouched and returns the same acknowledgment. Corrections and cancellations go through chapter officers, who should verify requests using the submitted email address. Do not delete a registration based only on an unverified message from someone else. Emailed self-service edit links require a transactional email service and are not enabled.

The API rejects chapter RSVPs when registration is disabled, the event has ended (Tampa calendar date), or the organizer handles registration. BSides Tampa and other conference listings use organizer links rather than the chapter RSVP form.

In the RSVP roster, mark attendees after confirming attendance. CPE export excludes unconfirmed attendees and invalid/missing ISC2 IDs, requires a positive explicit event credit amount, and asks an officer to review the roster. A self-reported membership checkbox is not membership verification. Spreadsheet-facing CSV values are formula-neutralized; suspicious values receive an apostrophe prefix, which downstream importers may preserve. Review exports before importing them elsewhere.

A presentation can have its own Hidden setting. A hidden parent event also keeps its resources private. Deleting or detaching a hidden event preserves privacy on its resources. Publishing a parent does not publish resources that were explicitly marked Hidden. New automatically generated announcements are linked to their event and follow its visibility. Historical announcements have no reliable event link: manually withdraw them when retracting an older event. Previously downloaded files, browser tabs, external calendar caches and third-party copies cannot be recalled by the website.

Rebuild after content changes to refresh static text, SEO and non-JavaScript views. The edge visibility guard prevents marked withdrawn database content from remaining in served HTML while a new build is pending. Mark every template wrapper containing event, resource or announcement data with its `data-content-event`, `data-content-presentation` or `data-content-update` identifier, including attributes. Never put private form data into static pages or uploaded files.

## Uploads and security headers

Uploads accept PNG, JPEG, GIF, WebP or PDF with matching file signatures. Maximum file size is 25 MiB; other slide formats should be exported to PDF or linked externally. Public website uploads must not include private attendee information. PDFs and unrecognized legacy documents download as sandboxed attachments. Existing raster images are checked before being served inline.

Middleware sets framing restrictions, `nosniff`, a referrer policy, and a minimal enforced CSP. The broader resource policy is report-only pending a full review of third-party sources. A report-only policy does not block scripts and has no configured reporting collector yet.

## Retention and rollout

See [the proposed retention procedure](docs/retention.md). Cleanup is disabled by default and no schedule is installed. Approve a retention policy and establish an officer-owned schedule before applying any cleanup; exported rosters and third-party records need separate handling. The public privacy page intentionally does not promise an unconfigured deletion deadline.

Apply migrations 007 through 010 before deploying this hardening change, after approval. They add presentation visibility, attendance, short-lived form counters, linked announcements and archive timestamps. Apply with `wrangler d1 migrations apply`, not `d1 execute`. Preview also uses the live database.

## Browser and runtime verification

Browser regression checks are optional when Playwright is not installed. To run them with an existing installation and Chromium:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/node_modules/playwright npm test
```

The browser tests check keyboard focus, dialog background isolation, no-JavaScript visibility and event registration actions. They make no production form submissions. Core tests use isolated in-memory databases. Runtime tests use the installed Miniflare/workerd from Wrangler and may require permission to open local sockets.
