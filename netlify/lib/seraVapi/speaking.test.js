// The speech tracker and the round-timer steps that wait for the interviewer to stop speaking. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { assistantSpeechStatus, createSpeechTracker } from './speaking.js'
import { createRoundTimers, roundNote } from './rounds.js'

const speechUpdate = (status, role = 'assistant') => ({ type: 'speech-update', status, role })

// A fake clock: setTimer runs callbacks when the test advances time.
function fakeClock() {
  let t = 0
  const pending = []
  return {
    now: () => t,
    setTimer: (fn, ms) => {
      pending.push({ at: t + ms, fn })
      return {}
    },
    advance(ms) {
      const end = t + ms
      for (;;) {
        pending.sort((a, b) => a.at - b.at)
        const next = pending[0]
        if (!next || next.at > end) break
        pending.shift()
        t = next.at
        next.fn()
      }
      t = end
    },
  }
}

test('speech status: only assistant speech-updates count', () => {
  assert.equal(assistantSpeechStatus(speechUpdate('started')), 'started')
  assert.equal(assistantSpeechStatus(speechUpdate('stopped')), 'stopped')
  assert.equal(assistantSpeechStatus(speechUpdate('started', 'user')), null)
  assert.equal(assistantSpeechStatus({ type: 'conversation-update' }), null)
  assert.equal(assistantSpeechStatus(null), null)
})

test('waitForQuiet: resolves at once with no signals, waits while speaking, then for the quiet gap', async () => {
  const clock = fakeClock()
  const speech = createSpeechTracker(clock)
  assert.equal(await speech.waitForQuiet('s'), true, 'nothing heard: nothing to wait for')

  speech.note('s', speechUpdate('started'))
  let done = null
  speech.waitForQuiet('s', { quietMs: 1500 }).then((v) => (done = v))
  clock.advance(5000)
  await Promise.resolve()
  assert.equal(done, null, 'still speaking')
  speech.note('s', speechUpdate('stopped'))
  clock.advance(1000)
  await Promise.resolve()
  assert.equal(done, null, 'stopped, but not quiet long enough')
  clock.advance(1000)
  await Promise.resolve()
  assert.equal(done, true)
})

test('waitForQuiet: gives up after maxMs so a backstop is never held forever', async () => {
  const clock = fakeClock()
  const speech = createSpeechTracker(clock)
  speech.note('s', speechUpdate('started'))
  let done = null
  speech.waitForQuiet('s', { maxMs: 20000 }).then((v) => (done = v))
  clock.advance(21000)
  await Promise.resolve()
  assert.equal(done, false)
})

test('round timers: the HR backstop handoff waits for quiet, and is dropped if Vinit handed off meanwhile', async () => {
  const sent = []
  let round = 'hr'
  let releaseQuiet
  const timers = createRoundTimers({
    send: async (url, message) => sent.push(message.type),
    isCurrent: async (sessionId, r, step) => (step === 'force-handoff' ? round === 'hr' : round === r),
    waitForQuiet: () => new Promise((resolve) => (releaseQuiet = resolve)),
    setTimer: (fn, ms) => (ms >= 265_000 && ms < 275_000 ? fn() : null), // fire only the force-handoff step
    clearTimer: () => {},
  })
  timers.start({ sessionId: 's', round: 'hr', seconds: 240, controlUrl: 'u' })
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(sent, [], 'nothing sent while Vinit is speaking')
  round = 'final' // Vinit's own handoff landed during his closing
  releaseQuiet()
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(sent, [], 'the forced handoff is skipped')
})

test('time notes: each round is told exactly how to close', () => {
  assert.match(roundNote('up', 'hr').message.content, /^Interview system note: time is up\. .*handoff_to_assistant/)
  assert.match(roundNote('up', 'final').message.content, /end_call_sonia/)
  assert.match(roundNote('up', 'final').message.content, /repeat/)
  assert.match(roundNote('up', 'screening').message.content, /show_offers/)
  assert.match(roundNote('nearly', 'hr').message.content, /^Interview system note: time is nearly up\. /)
  assert.equal(roundNote('up').message.content, 'Interview system note: time is up.', 'no round: the bare note')
})
