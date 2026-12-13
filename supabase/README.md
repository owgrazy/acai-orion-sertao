# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Migration reconciliation

The production-like sequence starts from the legacy schema already present in
the backup. `20261215000000` through `20261224000000` are structural/function
migrations; they must be reviewed and applied in timestamp order. The old
`20261220000000` demo-data adjustment is intentionally kept in `supabase/local`
and is never part of a production deployment. A local database that already
records that historical version should keep its existing history; do not invent
a remote history entry or replay the demo data against production.

After the structural sequence, run `20261225000000_validate_multistore_constraints`
as a production preflight. It only validates the seven constraints and must be
allowed to abort if live data contains an orphan or invalid status.
