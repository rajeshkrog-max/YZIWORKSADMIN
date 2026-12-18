// Sera Interview payment records (scope feature 27). The server refuses all but admins and owners.
import { mpFetch } from './marketplaceApi'

export function listPayments() {
  return mpFetch('/api/marketplace/hr/payments')
}
