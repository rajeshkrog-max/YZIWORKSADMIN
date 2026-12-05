// Spec 0006, AC-9: the status maps and the admin override. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { STATUSES, checkCreate, checkTransition } from './transitions.js'

const approved = { employerApproval: 'approved' }

test('employer approval map', () => {
  assert.deepEqual(checkTransition('employer', 'pending', 'approved', 'admin'), { ok: true })
  assert.deepEqual(checkTransition('employer', 'pending', 'rejected', 'admin'), { ok: false, error: 'reason_required' })
  assert.deepEqual(checkTransition('employer', 'pending', 'rejected', 'admin', { reason: 'no GSTIN' }), { ok: true })
  assert.deepEqual(checkTransition('employer', 'approved', 'suspended', 'admin', { reason: '  ' }), { ok: false, error: 'reason_required' })
  assert.deepEqual(checkTransition('employer', 'suspended', 'approved', 'admin'), { ok: true })
  assert.deepEqual(checkTransition('employer', 'pending', 'approved', 'employer'), { ok: false, error: 'invalid_transition' })
})

test('opportunity map, and the employer must be approved for every move to open', () => {
  assert.deepEqual(checkTransition('opportunity', 'draft', 'open', 'admin', approved), { ok: true })
  assert.deepEqual(checkTransition('opportunity', 'draft', 'open', 'admin', { employerApproval: 'pending' }), {
    ok: false,
    error: 'invalid_transition',
  })
  assert.deepEqual(checkTransition('opportunity', 'open', 'paused', 'system'), { ok: true })
  assert.deepEqual(checkTransition('opportunity', 'filled', 'open', 'admin', approved), { ok: true })
  assert.deepEqual(checkTransition('opportunity', 'submitted', 'rejected', 'admin'), { ok: false, error: 'reason_required' })
  // rejected and closed are final
  assert.deepEqual(checkTransition('opportunity', 'rejected', 'open', 'admin', approved), { ok: false, error: 'invalid_transition' })
  assert.deepEqual(checkTransition('opportunity', 'closed', 'draft', 'admin'), { ok: false, error: 'invalid_transition' })
})

test('override: needs a reason, is marked, and never skips the approved employer rule', () => {
  assert.deepEqual(checkTransition('opportunity', 'rejected', 'draft', 'admin', { override: true }), { ok: false, error: 'reason_required' })
  assert.deepEqual(checkTransition('opportunity', 'rejected', 'draft', 'admin', { override: true, reason: 'mistake' }), {
    ok: true,
    overridden: true,
  })
  assert.deepEqual(
    checkTransition('opportunity', 'rejected', 'open', 'admin', { override: true, reason: 'x', employerApproval: 'pending' }),
    { ok: false, error: 'invalid_transition' },
  )
  // Only admins may override.
  assert.deepEqual(checkTransition('application', 'rejected', 'shortlisted', 'candidate', { override: true, reason: 'x' }), {
    ok: false,
    error: 'invalid_transition',
  })
  // A move the map allows is a normal move even when override is set.
  assert.deepEqual(checkTransition('employer', 'pending', 'approved', 'admin', { override: true }), { ok: true })
  // An override cannot invent a status or stand still.
  assert.equal(checkTransition('opportunity', 'draft', 'archived', 'admin', { override: true, reason: 'x' }).ok, false)
  assert.equal(checkTransition('opportunity', 'draft', 'draft', 'admin', { override: true, reason: 'x' }).ok, false)
})

test('application map: candidate withdraws freely, admin withdraws with a reason, final states stay final', () => {
  assert.deepEqual(checkTransition('application', 'applied', 'withdrawn', 'candidate'), { ok: true })
  assert.deepEqual(checkTransition('application', 'applied', 'withdrawn', 'admin'), { ok: false, error: 'reason_required' })
  assert.deepEqual(checkTransition('application', 'interviewing', 'withdrawn', 'admin', { reason: 'no show' }), { ok: true })
  assert.deepEqual(checkTransition('application', 'applied', 'submitted_to_employer', 'admin'), { ok: false, error: 'invalid_transition' })
  assert.deepEqual(checkTransition('application', 'shortlisted', 'submitted_to_employer', 'admin'), { ok: true })
  assert.deepEqual(checkTransition('application', 'shortlisted', 'submitted_to_employer', 'employer'), {
    ok: false,
    error: 'invalid_transition',
  })
  assert.deepEqual(checkTransition('application', 'selected', 'withdrawn', 'candidate', { hasActiveEngagement: true }), {
    ok: false,
    error: 'invalid_transition',
  })
  assert.deepEqual(checkTransition('application', 'selected', 'withdrawn', 'candidate', { hasActiveEngagement: false }), { ok: true })
  assert.deepEqual(checkTransition('application', 'rejected', 'applied', 'candidate'), { ok: false, error: 'invalid_transition' })
  // The hidden row reopen of AC-5 is a system move, and only for a hidden row.
  assert.deepEqual(checkTransition('application', 'rejected', 'applied', 'system', { hiddenRow: true }), { ok: true })
  assert.deepEqual(checkTransition('application', 'rejected', 'applied', 'system', { hiddenRow: false }), {
    ok: false,
    error: 'invalid_transition',
  })
})

test('engagement, payment and assessment maps', () => {
  assert.deepEqual(checkTransition('engagement', 'assigned', 'cancelled', 'admin'), { ok: false, error: 'reason_required' })
  assert.deepEqual(checkTransition('engagement', 'in_progress', 'completed', 'admin'), { ok: true })
  assert.deepEqual(checkTransition('engagement', 'completed', 'in_progress', 'admin'), { ok: false, error: 'invalid_transition' })
  assert.deepEqual(checkTransition('payment', 'paid', 'disputed', 'admin'), { ok: false, error: 'reason_required' })
  assert.deepEqual(checkTransition('payment', 'disputed', 'due', 'admin'), { ok: true })
  assert.deepEqual(checkTransition('assessment_attempt', 'started', 'scored', 'system'), { ok: true })
  assert.deepEqual(checkTransition('assessment_attempt', 'scored', 'started', 'system'), { ok: false, error: 'invalid_transition' })
})

test('create rules', () => {
  assert.deepEqual(checkCreate('employer', 'pending', 'employer'), { ok: true })
  assert.equal(checkCreate('employer', 'approved', 'admin').ok, false)
  assert.deepEqual(checkCreate('opportunity', 'draft', 'admin'), { ok: true })
  assert.deepEqual(checkCreate('opportunity', 'submitted', 'employer', approved), { ok: true })
  assert.equal(checkCreate('opportunity', 'submitted', 'employer', { employerApproval: 'pending' }).ok, false)
  assert.equal(checkCreate('opportunity', 'open', 'admin').ok, false)
  assert.deepEqual(checkCreate('application', 'applied', 'candidate', { origin: 'applied' }), { ok: true })
  assert.deepEqual(checkCreate('application', 'shortlisted', 'admin', { origin: 'admin_suggested' }), { ok: true })
  assert.deepEqual(checkCreate('application', 'shortlisted', 'employer', { origin: 'employer_requested', ...approved }), { ok: true })
  assert.equal(checkCreate('application', 'shortlisted', 'employer', { origin: 'employer_requested', employerApproval: 'suspended' }).ok, false)
  // Safety rule 2: an engagement only from a selected application.
  assert.deepEqual(checkCreate('engagement', 'assigned', 'admin', { applicationStatus: 'selected' }), { ok: true })
  assert.equal(checkCreate('engagement', 'assigned', 'admin', { applicationStatus: 'interviewing' }).ok, false)
})

test('STATUSES lists every status of every map', () => {
  assert.deepEqual([...STATUSES.opportunity].sort(), ['closed', 'draft', 'filled', 'open', 'paused', 'rejected', 'submitted'])
  assert.equal(STATUSES.application.size, 7)
})
