// Optimistic version check (spec 0006, AC-10, call 11). Every update to a versioned record carries the
// version the editor last read; a stale one changes nothing and answers 409 stale_version. Each
// successful update, a system cascade included, adds exactly 1.
import { StaleVersionError, notFound } from './errors.js'
import { requireVersion } from './shared.js'

/** Update `model` row `id` only if it is still at `version`. Returns the updated row (read again). */
export async function updateVersioned(tx, model, { id, version, data }) {
  const v = requireVersion(version)
  const { count } = await tx[model].updateMany({ where: { id, version: v }, data: { ...data, version: { increment: 1 } } })
  if (count === 0) {
    const exists = await tx[model].findUnique({ where: { id }, select: { id: true } })
    throw exists ? new StaleVersionError() : notFound()
  }
  return tx[model].findUnique({ where: { id } })
}
