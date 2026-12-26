// Live call control: after the candidate taps an offer card, tell the squad
// what they chose and hand the SAME call to Vinit. Pure builders + one POST.
import { buildCallVariables, formatCtcRange } from '../seraCall/variables.js'
import { SQUAD_MEMBERS } from './squad.js'

// The offer sentences already end in a full stop; don't double it.
const bare = (text) => String(text).trim().replace(/[.\s]+$/, '')

export function offerContextMessage(offer) {
  // Practice (spec 0016): a real listing, not one of three invented offers. Only short, capped fields go in, never the listing text.
  if (offer.practice) {
    return (
      `Practice interview for a real job listing: ${offer.role} at ${offer.company}, ${offer.city}, ${offer.workMode}. ` +
      `Pay: ${offer.payText ?? 'not stated'}. ` +
      `Key requirements: ${offer.skills.join(', ')}. ` +
      `About the candidate and the role: ${bare(offer.whyFit)}. ` +
      `Final-round situation: ${bare(offer.finalTwist)}. ` +
      'Use only this job. Do not mention, compare or suggest any other job or offer.'
    )
  }
  return (
    `Candidate chose ${offer.company}, ${offer.role}, ${offer.city}, ${offer.workMode}, CTC ${formatCtcRange(offer.ctcMinLpa, offer.ctcMaxLpa)}. ` +
    `Skills: ${offer.skills.join(', ')}. ` +
    `Why it fits: ${bare(offer.whyFit)}. ` +
    `Final-round situation: ${bare(offer.finalTwist)}. ` +
    'Use only this offer.'
  )
}

// Practice (spec 0016): Sera's screening is about the real job and she must not talk about offers. Added as a system note
// when her round starts; only the short capped offer fields go in. Never sent for a normal interview.
export function practiceNoteMessage(offer) {
  return {
    type: 'add-message',
    triggerResponseEnabled: false,
    message: {
      role: 'system',
      content:
        `Interview system note: this is a PRACTICE interview for one real job: ${offer.role} at ${offer.company}. ` +
        'Ask your screening questions about this role and the candidate\'s resume. Do not mention, compare or suggest any other job, and do not say that offers or job options are on screen. ' +
        'When your screening questions are done, say you will now move on to the next round, call show_offers (it is only a signal and shows nothing), then stay silent.',
    },
  }
}

// Vinit's and Sonia's first messages use liquid variables ({{company}}, {{role}}...).
// A system message does not fill them, so the handoff carries them as variable values.
// Built by the same mapper as the call variables (buildCallVariables), not a second one.
const HANDOFF_VARIABLES = ['first_name', 'company', 'role', 'city', 'work_mode', 'ctc_range', 'requirements', 'final_twist', 'resume_brief', 'experience_level']
export function offerHandoffVariables(session, offer) {
  const all = buildCallVariables({ ...session, chosenOfferId: offer.id }, 'final')
  return Object.fromEntries(HANDOFF_VARIABLES.map((key) => [key, all[key]]))
}

// The two control messages, in the order they must be sent.
export function buildOfferControlMessages(offer, variableValues) {
  return [
    {
      type: 'add-message',
      triggerResponseEnabled: false,
      message: { role: 'system', content: offerContextMessage(offer) },
    },
    {
      type: 'handoff',
      destination: {
        type: 'assistant',
        assistantName: SQUAD_MEMBERS.hr,
        ...(variableValues ? { assistantOverrides: { variableValues } } : {}),
      },
      // No spoken `content`: it played over Vinit's own greeting. The handoff is silent.
    },
  ]
}

export async function sendControlMessage(controlUrl, message, fetchImpl = fetch) {
  return postControl(controlUrl, message, fetchImpl)
}

async function postControl(controlUrl, message, fetchImpl) {
  const res = await fetchImpl(controlUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`Vapi control ${message.type} failed (${res.status}): ${await res.text().catch(() => '')}`)
}

// If Vapi rejects the live `handoff` control message, ask Sera to use her own
// handoff_to_assistant tool (she has one, pointing at Vinit).
export const SERA_HANDOFF_NUDGE = {
  type: 'add-message',
  triggerResponseEnabled: true,
  message: {
    role: 'system',
    content: 'The candidate has chosen their offer (see the message above). Hand over to Vinit now by calling handoff_to_assistant. Say nothing else.',
  },
}

// Sequential on purpose: the offer must be in Vinit's context before he speaks.
// `waitForQuiet` (optional) resolves once Sera has stopped speaking: a handoff sent mid-sentence has the rest
// of her sentence spoken in Vinit's voice.
// → { via: 'handoff' | 'nudge' }. Throws if the offer context could not be added, or both handoff routes failed.
export async function sendOfferHandoff(controlUrl, offer, { variableValues, waitForQuiet, fetchImpl = fetch } = {}) {
  if (!controlUrl) throw new Error('No Vapi controlUrl stored for this session')
  const [addMessage, handoff] = buildOfferControlMessages(offer, variableValues)
  await postControl(controlUrl, addMessage, fetchImpl)
  if (waitForQuiet) await waitForQuiet()
  try {
    await postControl(controlUrl, handoff, fetchImpl)
    return { via: 'handoff' }
  } catch (err) {
    console.warn('[Vapi] live handoff rejected, asking Sera to hand over:', err.message)
    await postControl(controlUrl, SERA_HANDOFF_NUDGE, fetchImpl)
    return { via: 'nudge' }
  }
}
