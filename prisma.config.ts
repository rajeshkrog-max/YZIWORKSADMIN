// Prisma CLI config (spec 0005). Prisma 7 loads this file itself, so it needs no build step.
//
// MARKETPLACE_MIGRATE_URL is the owner connection (role yzi_owner) used only by `prisma migrate`.
// The deploy passes it inline on the server; locally `npm run db:dev` prints the value to export.
// SHADOW_DATABASE_URL is the throwaway database `migrate dev` diffs against (local authoring only).
//
// Both are optional here on purpose: `prisma generate` (run by `pretest` and the deploy) needs no
// database, so a fresh checkout must not fail for a missing URL. `prisma.config`'s own env() helper
// throws when a variable is unset, so plain process.env is read instead.
import { defineConfig } from 'prisma/config'

const url = process.env.MARKETPLACE_MIGRATE_URL
const shadowDatabaseUrl = process.env.SHADOW_DATABASE_URL

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  ...(url ? { datasource: { url, ...(shadowDatabaseUrl ? { shadowDatabaseUrl } : {}) } } : {}),
})
