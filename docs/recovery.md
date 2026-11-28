# Recovery drill

This runbook separates what the repository can prove locally from the backup, retention, and media-recovery controls that must be verified by the operator in Turso, Cloudflare R2, GitHub, and Vercel. Do not point a restore command at production.

## Backup sources

- Check available [point-in-time recovery](https://docs.turso.tech/features/point-in-time-recovery) points and retention for the production database in Turso.
- The production migration workflow creates a SQLite backup before applying pending schema migrations. GitHub retains the backup artifact for 14 days.
- Production park data imports skip replica backups to conserve the Turso sync quota.
- The optional manual command `npm run db:backup` downloads a fresh SQLite replica to your machine and uses the same sync quota.

## Safe database drill

Run this on a trusted machine with a downloaded backup file. The command accepts only a local SQLite file path; it does not read `DATABASE_URL`, does not connect to Turso, and does not use R2 credentials.

```sh
npm run db:verify-backup -- 'data/backups/<backup-file>.db'
```

It copies the supplied backup into a new operating-system temporary directory, runs `PRAGMA quick_check`, applies the repository migrations only to that copy, then checks:

- no migration remains pending after the isolated restore;
- SQLite foreign-key integrity;
- non-empty full and thumbnail image keys; and
- valid JSON in published year-review and date-range-review snapshots.

It prints `"status":"complete"` only when those checks pass, including record counts for parks, visits, trips, images, and published review snapshots. The copied database is removed automatically. The source backup remains unchanged. A failure means the isolated copy was not accepted; it does not modify production.

Record the date, backup timestamp, command output, duration, result, and any recovery gap in the operations log. A current database backup may need migrations during the drill; that count is reported as `appliedMigrationCount` and is safe because it happens only in the temporary copy.

## Verify recovery controls

Before deleting retained media sources, record dated evidence for these controls:

1. Turso: backup/PITR retention, access roles, and the restore target that is separate from the production database URL.
2. GitHub: check access to the 14-day migration artifacts and whether their retention meets the recovery target.
3. R2: bucket privacy, object versioning or an independent copy policy, retention, and restricted recovery access. The database drill validates keys, not object bytes.
4. A disposable media recovery: copy a small approved media sample to a separate non-production bucket, compare the restored objects with the database references, and remove only that disposable copy afterward.
5. Vercel: confirm the production migration check still runs before dependent deployment promotion.

Document the approved recovery point and recovery time objectives and the recovery contact in the operations log.

## Never do this in a drill

- Do not overwrite the production Turso URL.
- Do not restore production media into a public bucket.
- Do not delete objects or rely on absence from image rows: frozen published-review snapshots can still reference image keys.
- Do not put database backups or copied media in the repository, CI logs, or a broadly shared location.
