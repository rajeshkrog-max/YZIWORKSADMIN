// Phone numbers that have already applied through the Early Builder or Early Partner form (QA 13 Dec, item 18).
// Only a keyed hash of "form type + number" is kept, never the number, so the file cannot be read back into
// numbers. It lives in the file store (not the marketplace database), so a database outage never blocks a form.
// Every function fails open: a store problem lets the application through.
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { indianMobile } from '../netlify/lib/fields/kinds.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const FORM_TYPES = ['builder', 'partner']
export const PHONE_TAKEN_MESSAGE =
  'This phone number has already been used to apply. If that is a mistake, please write to support@yziworks.com and we will help.'

/**
 * The 10 digit Indian mobile number in `value` after the shared indianMobile cleaning (spec 0020, AC-15), or null.
 * Every number that passed before ('9876543210', '+91 98765 43210') gives the same 10 digits, so stored hashes still match.
 */
export function tenDigits(value) {
  const r = indianMobile.safeParse(String(value ?? ''))
  return r.success ? r.data : null
}

export function createPhoneStore({ dir = process.env.SERA_DATA_DIR || path.join(__dirname, 'data'), secret = process.env.R2_SECRET_ACCESS_KEY || 'yzi-form-phones' } = {}) {
  const file = path.join(dir, 'form_phones.json')
  const keyOf = (formType, phone) => crypto.createHmac('sha256', secret).update(`form-phone:${formType}:${phone}`).digest('hex')
  let queue = Promise.resolve()

  async function read() {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (err) {
      if (err.code === 'ENOENT') return {}
      throw err
    }
  }

  return {
    /** → true when this number already applied on this form. false on any problem. */
    async has(formType, phone) {
      try {
        if (!FORM_TYPES.includes(formType) || !tenDigits(phone)) return false
        return Object.hasOwn(await read(), keyOf(formType, tenDigits(phone)))
      } catch (err) {
        console.error('[form-phones] read failed:', err.message)
        return false
      }
    },
    /** Remember that this number applied. One write at a time, written to a temp file then renamed. */
    add(formType, phone) {
      const run = async () => {
        try {
          if (!FORM_TYPES.includes(formType) || !tenDigits(phone)) return
          const all = await read()
          all[keyOf(formType, tenDigits(phone))] = new Date().toISOString().slice(0, 10)
          await fs.mkdir(dir, { recursive: true })
          const tmp = `${file}.${process.pid}.tmp`
          await fs.writeFile(tmp, JSON.stringify(all), { encoding: 'utf8', mode: 0o600 })
          await fs.rename(tmp, file)
        } catch (err) {
          console.error('[form-phones] write failed:', err.message)
        }
      }
      queue = queue.then(run, run)
      return queue
    },
  }
}
