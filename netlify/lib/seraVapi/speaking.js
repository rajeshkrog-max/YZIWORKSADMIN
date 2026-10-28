// Is the interviewer speaking right now? Pure: the clock and timers are injected.
//
// Vapi sends `speech-update` server messages ({ status: 'started' | 'stopped', role: 'assistant' | 'user' }).
// A handoff or hang-up sent while an assistant is mid-sentence cuts it off, and in a squad the rest of the
// sentence is then spoken in the NEXT assistant's voice. So the server waits for quiet before sending one.

export const QUIET_MS = 1500 // the assistant has been silent this long
export const MAX_WAIT_MS = 20000 // never hold a backstop longer than this

// → 'started' | 'stopped' | null for an assistant speech-update, else null
export function assistantSpeechStatus(message) {
  if (message?.type !== 'speech-update' || message.role !== 'assistant') return null
  return message.status === 'started' || message.status === 'stopped' ? message.status : null
}

export function createSpeechTracker({ now = Date.now, setTimer = setTimeout } = {}) {
  const state = new Map() // sessionId -> { speaking, changedAt }

  const isQuiet = (sessionId, quietMs) => {
    const s = state.get(sessionId)
    if (!s) return true // no signals: nothing to wait for
    return !s.speaking && now() - s.changedAt >= quietMs
  }

  return {
    // Feed every Vapi server message for this session. → true when it was an assistant speech-update.
    note(sessionId, message) {
      const status = assistantSpeechStatus(message)
      if (!sessionId || !status) return false
      state.set(sessionId, { speaking: status === 'started', changedAt: now() })
      return true
    },
    isSpeaking: (sessionId) => state.get(sessionId)?.speaking === true,
    forget: (sessionId) => state.delete(sessionId),
    // Resolves true once quiet, false when it gave up after maxMs (the caller goes ahead either way).
    waitForQuiet(sessionId, { quietMs = QUIET_MS, maxMs = MAX_WAIT_MS, pollMs = 250 } = {}) {
      const deadline = now() + maxMs
      return new Promise((resolve) => {
        const check = () => {
          if (isQuiet(sessionId, quietMs)) return resolve(true)
          if (now() >= deadline) return resolve(false)
          const handle = setTimer(check, pollMs)
          handle?.unref?.()
        }
        check()
      })
    },
  }
}
