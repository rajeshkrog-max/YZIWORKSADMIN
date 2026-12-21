// Which menu items a signed in account sees (spec 0008 AC-1, spec 0013 AC-6, changed on 22 Dec 2026 at the
// owner's request). Pure, so the Navbar, the marketplace header and the account menu cannot disagree.
//
// * A business account (it has a business, and no recruitment role) sees no worker pages: no Find Work, Meet Ai
//   Sera, Dashboard or My profile. It sees Find People, My Requirements and About Us. The worker pages still open
//   by address for a signed in person, except that Dashboard, My profile and the worker check send a business
//   account to /business.
// * Recruitment staff (HR, admins, owners) with no worker profile and no business do not see Dashboard or My
//   profile either; they have no worker data to show.
// * Everyone else (guests, talent) sees the full set.
export const isStaff = (me) => Boolean(me?.roles?.hr || me?.roles?.admin || me?.roles?.owner)

export function isBusinessOnly(me) {
  return Boolean(me?.employer) && !isStaff(me)
}

/** Staff who never made a worker profile: no Dashboard or My profile. */
export function isStaffOnly(me) {
  return Boolean(me) && isStaff(me) && !me.hasProfile && !me.employer
}

/** Dashboard and My profile (the worker side of the site). */
export const showWorkerMenus = (me) => !isBusinessOnly(me) && !isStaffOnly(me)

/** The top menu, one list for the site Navbar, its phone menu and the marketplace header. [path, label] */
export function mainLinks(me) {
  if (isBusinessOnly(me)) {
    return [
      ['/business', 'Find People'],
      ['/business/requirements', 'My Requirements'],
      ['/about', 'About Us'],
    ]
  }
  return [
    ['/work', 'Find Work'],
    ['/business', 'Find People'],
    ['/meet-sera', 'Meet Ai Sera'],
    ['/about', 'About Us'],
    ...(me && showWorkerMenus(me) ? [['/dashboard', 'Dashboard']] : []),
    ...(me?.roles?.hr ? [['/recruitment/jobs', 'Recruitment']] : []),
  ]
}
