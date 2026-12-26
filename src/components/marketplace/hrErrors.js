import { errorMessage } from '../../services/marketplaceApi'

/** Words for a refused HR save or switch (spec 0007, AC-7, AC-10). */
export function switchError(r) {
  switch (r.data?.error) {
    case 'stale_version':
      return 'Someone else changed this job. Reload the page and try again.'
    case 'not_publishable':
      return 'This job is a draft, submitted or rejected, so it cannot be made visible.'
    case 'invalid_transition':
      return 'A paused or closed job cannot be made active again here.'
    case 'duplicate':
      return `This would duplicate job #${r.data.ref} (same company, title and city).`
    case 'pin_required':
      return r.data?.message || 'Add a 6 digit PIN code before making an on site or hybrid job visible.'
    default:
      return errorMessage(r)
  }
}
