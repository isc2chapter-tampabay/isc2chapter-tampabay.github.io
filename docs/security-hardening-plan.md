# Website review remediation

The chapter requested implementation of the adversarial review findings. Preserve Eleventy, Cloudflare Pages, the event-first layout, guest welcome, and existing chapter decisions.

## Implementation

1. Public forms: reproduce unsafe duplicate updates, missing bot configuration, registration-state bypasses and malformed inputs. Centralize bounded JSON validation and fail-closed Turnstile verification. Add short-lived hashed rate-limit counters. Make duplicate submissions non-destructive. Use officer-assisted corrections until a transactional email service is selected.
2. Content privacy: preserve hidden presentations when deleting or detaching events, filter related public data, and check static HTML content identifiers at the edge before responding. Link new generated news to its event. Do not guess historical announcement relationships.
3. Officer workflow: add explicit attendance, safe roster exports, required credit values, and a review step. Preserve privacy unless an officer explicitly changes it.
4. Uploads: accept verified raster images and PDF, cap size, and isolate download behavior for arbitrary legacy documents. Preserve existing raster image display.
5. Visitors: share event-registration rules across server, templates and browser. Repair keyboard dialogs and no-JavaScript content. Add form notices, a privacy page, configurable Sessionize destination, and membership checkout guidance without inventing billing terms.
6. Operations: fail production builds on content-fetch errors, align Node/Wrangler versions, run regression checks in CI, and document retention and publication procedures.

## Verification and rollout

Use Node's test runner with real in-memory SQLite for database behavior, mocked external bot/email services, and browser tests for focus and visibility. Validate Eleventy templates and build to a temporary directory, not tracked output. Check the integrated worker in a local isolated environment where practical.

Changes requiring database columns ship as numbered migrations and matching schema edits. Remote migrations and production deployment remain separate actions requiring approval under AGENTS.md. Preview shares the live database and is not an isolated test database. Do not submit synthetic records there.

## Configuration decisions

Sessionize URL and Stripe recurrence details require chapter confirmation. Keep uncertain statements out of public copy. Retention cleanup defaults disabled until policy approval; preparation must not silently delete existing records. Security fixes should work without a new mail vendor.
