// StoreCheck repository (spec 0005). Marker rows the operator writes before a restart, reboot, deploy
// or restore, and checks after (AC-4, AC-6). Repositories take the Prisma client as a parameter
// (spec 0005 rule 9) so tests can pass a PGlite backed one.

export function addStoreCheck(prisma, note) {
  return prisma.storeCheck.create({ data: { note } })
}

export function listStoreChecks(prisma) {
  return prisma.storeCheck.findMany({ orderBy: { createdAt: 'asc' } })
}
