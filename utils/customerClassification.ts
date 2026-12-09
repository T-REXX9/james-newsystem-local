import { Contact, CustomerStatus } from '../types';

/**
 * Customers are everyone except prospects without sales history (case 182).
 * A prospect that already has sales is a customer. Used to keep prospects out
 * of customer-only pages (ledger, collection, returns, freight, etc.).
 */
export const isCustomerContact = (contact: Pick<Contact, 'isCustomer' | 'status'>): boolean => {
  if (typeof contact.isCustomer === 'boolean') return contact.isCustomer;
  return contact.status !== CustomerStatus.PROSPECTIVE && contact.status !== CustomerStatus.VERIFIED_PROSPECT;
};
