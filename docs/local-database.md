# Local database setup

`npm run dev` loads both `.env` and `.env.local`. A successful database connection only checks connectivity. The deletion, paid-order and support workers need the current database schema.

From the API directory, check migration history without applying changes.

```powershell
npm run db:migrate:status
```

If it reports pending migrations, confirm that the effective `DATABASE_URL` points to your intended development database and schema. An API running on localhost can still connect to a shared database. Use an isolated development database, or coordinate the migration with the owner of the shared database.

Once the target has been confirmed, apply the existing migrations.

```powershell
npm run db:migrate:deploy
```

Both migration commands use the same environment files and load order as `npm run dev`. The deploy command applies checked-in migrations without resetting the database or generating a new migration. Review failed or divergent migration history before proceeding.

The API reports missing worker schema at startup, holds readiness at HTTP 503, and checks again every 30 seconds. After the required schema appears, the workers start and the API logs `Deletion, support and payment workers initialized`. Process liveness remains available at `/health`. Verify readiness at `/ready`.

The Node `DEP0205` message is a deprecation warning from the development tooling. Address it separately from database schema issues.
