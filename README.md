# ISC2 Tampa Bay Chapter Website

Source for [isc2chapter-tampabay.org](https://isc2chapter-tampabay.org), the website of the ISC2 Tampa Bay Chapter.

## How it works

- **Pages:** [Eleventy v3](https://www.11ty.dev/) with Nunjucks templates and plain CSS
- **Hosting:** Cloudflare Pages (`isc2-tampa-bay-chapter`)
- **API:** Cloudflare Pages Functions in `functions/`, served at `/api/*`
- **Data:** Cloudflare D1 (`isc2-tampa-db`) for events, presentations, sponsors, updates, RSVPs, mentorship, and volunteers
- **Uploads:** Cloudflare R2 (`isc2-tampa-uploads`), served at `/uploads/*`
- **Forms:** Cloudflare Turnstile for bot checks, Mailchimp for newsletter signups

Content stored in D1 is fetched from the API when the site builds, then refreshed in the browser by `src/js/dynamic.js`. Saved changes appear without a new deploy.

## Getting started

Requires Node.js 22.12 or later (needed by Wrangler). There is no test suite or linter.

```sh
npm ci
npm run serve
```

This serves the static pages with the fallback data in `src/_fallbacks/`. The API and `/admin` saving do not run in this mode.

| Command | Purpose |
| --- | --- |
| `npm run serve` | Dev server with live reload |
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

Files in `src/_fallbacks/` are used only when `API_URL` is unset or the API is unavailable at build time. Editing them does not change live content.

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

GitHub Actions also needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Never commit secrets.

If `CF_ACCESS_TEAM_DOMAIN` or `CF_ACCESS_AUD` is missing in a deployed environment, protected routes return 503.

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
npx @11ty/eleventy --dryrun
```

Code and content conventions (dates, event types, images, files not to edit) are in [AGENTS.md](AGENTS.md), which applies to people and coding agents.
