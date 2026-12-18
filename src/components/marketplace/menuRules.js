// Spec 0013 AC-6: a signed in account that has a business and no job seeker profile does not see Find Work or
// My Work in any menu. HR, admins and owners, and anyone with a profile, keep them. The pages still open by
// address, and guests still see Find Work.
export function isBusinessOnly(me) {
  if (!me?.employer) return false
  if (me.hasProfile) return false
  if (me.roles?.hr || me.roles?.admin || me.roles?.owner) return false
  return true
}
