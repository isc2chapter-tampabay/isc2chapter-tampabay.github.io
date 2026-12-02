# Proposed retention policy, inactive

This policy has not been approved. The repository includes preparation and an offline review command only. No cleanup schedule is configured, no remote cleanup has been run as part of this work, and migration 010 does not delete data. Approval of the periods and a separate operational schedule are required before enabling cleanup.

The proposed periods are:

| Data | Proposed period | Clock starts |
| --- | --- | --- |
| RSVP accommodation notes (`rsvps.notes`) | 30 days | After the event's final day |
| Complete RSVP records, including attendance and ISC2 ID | 365 days | After the event's final day |
| Archived mentorship requests | 365 days | When the request is archived |
| Archived volunteer applications | 365 days | When the application is archived |
| Archived sponsor inquiries | 365 days | When the inquiry is archived |

The proposed notes rule clears all RSVP free-text notes, because accommodation information is not stored separately. It does not delete the rest of the RSVP. Active mentorship requests, volunteer applications, and sponsor inquiries are retained. Future events and events with a future end date are retained. Event cleanup waits until after the cutoff calendar day; archive cleanup uses UTC timestamps. Unparseable event dates or archive timestamps do not match the cleanup queries. Reopening a request clears its archive timestamp; archiving it again starts a new clock. Repeated saves of an already archived request preserve its original archive timestamp.

Migration `010_retention_timestamps.sql` adds `archived_at` to mentorship requests and volunteer applications. Existing archived rows receive the migration time, so they receive a full retention period instead of being deleted based on an old submission date. Rows without an archive timestamp are not eligible for cleanup. Apply this migration through the normal approved migration process before any future cleanup command. The schema file includes the new columns for fresh installations.

Generate reviewable count queries without connecting to a database:

```sh
node scripts/retention.mjs
```

This default command prints SQL only. It does not execute counts, start Wrangler, contact Cloudflare, change files, or delete records. The printed statements can be reviewed and then run as read-only queries by an authorized operator. Counts overlap: a long-expired RSVP can appear in both the notes and full-record counts.

The CLI also accepts `--dry-run --policy /path/to/policy.json`. A proposed policy file looks like this:

```json
{
  "approved": false,
  "accommodationNotesDays": 30,
  "rsvpDays": 365,
  "archivedRequestsDays": 365
}
```

The tool rejects missing, fractional, nonnumeric, or shorter-than-proposed periods and unknown fields. Longer periods are configurable. Any decision to use shorter periods requires a reviewed code and policy change. Do not change `approved` to `true` until the chapter has explicitly approved the policy. Keep operator policy files outside the public repository.

After approval, migration deployment, read-only count review, and confirmation that the operator may delete the identified records, the deliberate apply command is:

```sh
node scripts/retention.mjs --apply --remote --policy /path/to/approved-policy.json
```

Both flags, a policy file, and `approved: true` are mandatory. This command invokes the installed Wrangler against the live `isc2-tampa-db` database; it is not a preview-only operation. It deletes matching rows and clears matching notes. There is no automatic scheduled invocation in this repository. Preview and production share this database.

The SQL is safe to rerun for records already cleaned, but a failed command may have completed some statements. Inspect counts and the failure before retrying. Cleanup does not revoke previously downloaded CSV files or remove copies from backups, external services, or officers' devices. Their retention and any audit/export needs must be addressed when the chapter approves the policy and operational schedule.
