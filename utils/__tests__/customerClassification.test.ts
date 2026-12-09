import { describe, expect, it } from 'vitest';
import { CustomerStatus } from '../../types';
import { isCustomerContact } from '../customerClassification';
import { mapApiCustomerToContact } from '../../services/customerDatabaseLocalApiService';

describe('customer vs prospect (case 182)', () => {
  it('treats a prospect with sales history as a customer', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'p-1', company: 'Prospect With Sales', profile_type: 'Prospect', verification: 'Verified', status: 1, is_customer: 1,
    } as any);
    expect(contact.status).toBe(CustomerStatus.ACTIVE);
    expect(isCustomerContact(contact)).toBe(true);
  });

  it('keeps a prospect without sales history out of the customer list', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'p-2', company: 'New Prospect', profile_type: 'Prospect', verification: 'Verified', status: 1, is_customer: 0,
    } as any);
    expect(contact.status).toBe(CustomerStatus.VERIFIED_PROSPECT);
    expect(isCustomerContact(contact)).toBe(false);
  });

  it('falls back to the status when the API does not send the flag', () => {
    expect(isCustomerContact({ status: CustomerStatus.ACTIVE })).toBe(true);
    expect(isCustomerContact({ status: CustomerStatus.INACTIVE })).toBe(true);
    expect(isCustomerContact({ status: CustomerStatus.PROSPECTIVE })).toBe(false);
    expect(isCustomerContact({ status: CustomerStatus.VERIFIED_PROSPECT })).toBe(false);
  });
});
