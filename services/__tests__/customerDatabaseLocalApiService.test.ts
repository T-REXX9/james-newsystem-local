import { CustomerStatus } from '../../types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchDailyCallMasterList, invalidateDailyCallMasterListCache } from '../dailyCallMonitoringService';
import { fetchStarredCustomerIds } from '../customerStarService';
import { bulkUpdateContacts, fetchContactTransactions, deleteCustomer, fetchContactById, fetchContactForDailyCall, fetchContacts, mapApiCustomerToContact, mapContactPayloadToApi, mapContactUpdatesToApi, setCustomerStarred, updateContact } from '../customerDatabaseLocalApiService';

const reloadStanding = (patch: Record<string, unknown>) =>
  mapApiCustomerToContact({
    session_id: 'sess-standing',
    company: 'Standing Co',
    status: patch.status as number,
    debt_type: String(patch.debt_type ?? ''),
    profile_type: String(patch.profile_type ?? 'Old'),
    verification: String(patch.verification ?? ''),
  }).status;

describe('customer database price and discount codes', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('shows the current active sales agent name and never exposes an inactive agent ID as a name', () => {
    const assigned = mapApiCustomerToContact({
      session_id: 'cust-current-agent',
      sales_person_id: '42',
      sales_person_name: 'Current Agent',
    });
    const unassigned = mapApiCustomerToContact({
      session_id: 'cust-inactive-agent',
      sales_person_id: '42',
      sales_person_name: '',
    });

    expect(assigned.salesman).toBe('Current Agent');
    expect(assigned.assignedAgent).toBe('Current Agent');
    expect(unassigned.salesman).toBe('');
    expect(unassigned.assignedAgent).toBe('');
    expect(unassigned.assignedAgentId).toBe('42');
  });

  it('shows a blank contact-person birthday for legacy empty-date placeholders', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-birthdays',
      contacts: [
        { id: 1, lfname: 'Legacy', lbday: '1970-01-01' },
        { id: 2, lfname: 'Zero', lbday: '0000-00-00' },
        { id: 3, lfname: 'Missing', lbday: null },
        { id: 4, lfname: 'Real', lbday: '1996-05-22' },
      ],
    });
    expect(contact.contactPersons.map((cp) => cp.birthday)).toEqual(['', '', '', '1996-05-22']);
  });

  it('maps the shared customer star flag from the API', () => {
    expect(mapApiCustomerToContact({ session_id: 'starred-1', is_starred: 1 }).isStarred).toBe(true);
    expect(mapApiCustomerToContact({ session_id: 'starred-2', is_starred: 0 }).isStarred).toBe(false);
  });

  it('writes star changes through the dedicated star endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { is_starred: true } }),
    } as Response);

    await setCustomerStarred('customer/1', true);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/customer-database/customer%2F1/star');
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({ main_id: 1, is_starred: true });
  });

  it('always reads the shared star list without using a cached response', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ data: { items: ['starred-customer'] } }),
    } as Response);

    await expect(fetchStarredCustomerIds()).resolves.toEqual(['starred-customer']);
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('maps the legacy company name for display and local search', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-legacy-name',
      company: 'Current Company Name',
      old_name: 'Former Company Name',
    });

    expect(contact.pastName).toBe('Former Company Name');
  });

  it('maps persisted price and discount codes from the customer database', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-1',
      company: 'Acme Trading',
      price_code: 'vip 2',
      price_group: 'vip2',
      discount_code: 'vip gold',
    });

    expect(contact.priceGroup).toBe('vip 2');
    expect(contact.priceCode).toBe('vip 2');
    expect(contact.discountCode).toBe('vip gold');
  });

  it('writes price code and discount code back to the API payload', () => {
    const payload = mapContactPayloadToApi({
      company: 'Acme Trading',
      priceCode: 'vip 3',
      discountCode: 'vip platinum',
    });

    expect(payload.price_group).toBe('vip 3');
    expect(payload.discount_code).toBe('vip platinum');
  });

  it('writes the selected team ID when creating a prospect', () => {
    const payload = mapContactPayloadToApi({ __salesTeamId: 23 } as any);

    expect(payload.sales_team_id).toBe(23);
  });

  it('maps and writes the ordered customer delivery addresses', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-delivery-addresses',
      company: 'Acme Trading',
      delivery_address: 'Warehouse A',
      delivery_addresses: ['Warehouse A', 'Branch B'],
    });

    expect(contact.deliveryAddresses).toEqual(['Warehouse A', 'Branch B']);
    expect(mapContactUpdatesToApi({ deliveryAddresses: contact.deliveryAddresses })).toEqual({
      delivery_addresses: ['Warehouse A', 'Branch B'],
    });
  });

  it('sends partial discount code updates without requiring price changes', () => {
    expect(mapContactUpdatesToApi({ discountCode: 'vip silver' })).toEqual({
      discount_code: 'vip silver',
    });
  });

  it('round-trips dealership terms through the customer update payload', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-dealer-terms',
      dealer_terms: 'Minimum monthly purchase',
    });

    expect(contact.dealershipTerms).toBe('Minimum monthly purchase');
    expect(mapContactUpdatesToApi({ dealershipTerms: contact.dealershipTerms })).toEqual({
      dealer_terms: 'Minimum monthly purchase',
    });
  });

  it('maps every customer edit field to its persisted API column', () => {
    const payload = mapContactUpdatesToApi({
      company: 'Edited Company',
      email: 'customer@example.com',
      phone: '5550101',
      mobile: '5550102',
      customerSince: '2020-02-03',
      assignedAgentId: 'agent-7',
      __salesTeamId: 23,
      referBy: 'Trade show',
      address: '1 Main St',
      province: 'Cebu',
      city: 'Cebu City',
      area: 'Central',
      deliveryAddress: 'Warehouse A',
      deliveryAddresses: ['Warehouse A', 'Branch B'],
      tin: '123-456',
      priceGroup: 'vip 2',
      businessLine: 'Automotive',
      terms: '30 days',
      transactionType: 'Invoice',
      vatType: 'VAT Registered',
      vatPercentage: '12',
      dealershipTerms: 'Minimum purchase',
      dealershipSince: '2021-04-05',
      dealershipQuota: 150000,
      creditLimit: 250000,
      preferredBrand: 'Ishinomoto',
      status: CustomerStatus.ACTIVE,
      isHidden: true,
      debtType: 'Good',
      comment: 'Edited note',
      recordImage: 'https://example.com/customer.png',
      recordImagePosition: '25,75',
    });

    expect(payload).toEqual({
      company: 'Edited Company',
      email: 'customer@example.com',
      phone: '5550101',
      mobile: '5550102',
      sales_person_id: 'agent-7',
      sales_team_id: 23,
      refer_by: 'Trade show',
      address: '1 Main St',
      province: 'Cebu',
      city: 'Cebu City',
      area: 'Central',
      delivery_address: 'Warehouse A',
      delivery_addresses: ['Warehouse A', 'Branch B'],
      tin: '123-456',
      price_group: 'vip 2',
      business_line: 'Automotive',
      terms: '30 days',
      transaction_type: 'Invoice',
      vat_type: 'VAT Registered',
      vat_percent: 0.12,
      since: '2020-02-03',
      dealer_since: '2021-04-05',
      dealer_terms: 'Minimum purchase',
      dealer_quota: 150000,
      credit_limit: 250000,
      preferred_brand: 'Ishinomoto',
      status: 0,
      profile_type: 'Old',
      debt_type: 'Good',
      notes: 'Edited note',
      record_image: 'https://example.com/customer.png',
      record_image_position: '25,75',
    });
  });

  it('maps the existing sales team ID for authorized edits', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-team',
      sales_team_id: '23',
    });

    expect(contact.teamId).toBe('23');
    expect(mapContactUpdatesToApi({ __salesTeamId: contact.teamId })).toEqual({ sales_team_id: 23 });
  });

  it('saves a hidden prospective as hidden while retaining its prospect status', () => {
    expect(mapContactUpdatesToApi({
      status: CustomerStatus.PROSPECTIVE,
      verification: 'Unverified',
      isHidden: true,
    })).toMatchObject({
      status: 0,
      profile_type: 'Prospect',
      verification: 'Unverified',
    });
  });
});

describe('customer database saves and daily call cache', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    invalidateDailyCallMasterListCache();
  });

  it('saves prospect contact-person edits without a Customer Database read or delete request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { updated: true } }),
    } as Response);

    await updateContact('prospect-1', {
      company: 'Updated Prospect',
      contactPersons: [
        { id: '123', enabled: true, name: 'Updated Contact', position: 'Buyer', birthday: '', telephone: '5551234', mobile: '09123456789', email: 'buyer@example.com' },
        { id: 'new-person', enabled: true, name: 'New Contact', position: '', birthday: '', telephone: '', mobile: '', email: '' },
      ],
    }, '42', { preserveExistingContactPersons: true });

    const requests = fetchSpy.mock.calls.map(([url, init]) => ({ url: String(url), method: (init as RequestInit)?.method }));
    expect(requests).toEqual([
      expect.objectContaining({ url: expect.stringContaining('/customer-database/prospect-1'), method: 'PATCH' }),
      expect.objectContaining({ url: expect.stringContaining('/customer-database/contacts/123'), method: 'PATCH' }),
      expect.objectContaining({ url: expect.stringContaining('/customer-database/prospect-1/contacts'), method: 'POST' }),
    ]);

    const existingPersonPatch = fetchSpy.mock.calls.find(([url, init]) =>
      String(url).includes('/customer-database/contacts/123') && (init as RequestInit)?.method === 'PATCH'
    );
    expect(JSON.parse(String(existingPersonPatch?.[1]?.body))).toMatchObject({
      main_id: 1,
      first_name: 'Updated',
      last_name: 'Contact',
      position: 'Buyer',
      phone: '5551234',
      mobile: '09123456789',
      email: 'buyer@example.com',
      birthday: '',
    });
  });

  it('shows a Daily Call recovery buyer as Inactive in Customer Data', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{ session_id: 'adtech-1', company: 'AdTech Engineering', status: 1 }],
            meta: { total_pages: 1 },
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{
              id: 'adtech-1',
              list_category: 'recovery',
              last_purchase_date_raw: '2025-09-30',
              priority_transaction_count: 0,
              ledger_transaction_count: 1,
            }],
            meta: { from_date: '2025-10-01', count: 1 },
          },
        }),
      } as Response);

    const contacts = await fetchContacts();

    expect(contacts).toHaveLength(1);
    expect(contacts[0].status).toBe(CustomerStatus.INACTIVE);
  });

  it('loads the complete customer picker without applying a result cap', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({
        data: {
          items: [
            { session_id: 'customer-1', company: 'First Customer' },
            { session_id: 'customer-999', company: 'Customer Beyond Five Hundred' },
          ],
          meta: { total_pages: 99 },
        },
      }),
    } as Response);

    const contacts = await fetchContacts({ lightweight: true });
    const requestUrl = String(fetchSpy.mock.calls[0][0]);

    expect(contacts).toHaveLength(2);
    expect(requestUrl).toContain('mode=picker');
    expect(requestUrl).toContain('per_page=0');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('can surface picker request failures to pages that need an explicit error state', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Customer API unavailable'));

    await expect(fetchContacts({ lightweight: true, throwOnError: true }))
      .rejects.toThrow('Customer API unavailable');
  });

  it('marks a Daily Call recovery buyer Inactive when loading customer detail', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: { session_id: 'adtech-1', company: 'AdTech Engineering', status: 1 },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{
              id: 'adtech-1',
              list_category: 'recovery',
              last_purchase_date_raw: '2025-09-30',
              priority_transaction_count: 0,
              ledger_transaction_count: 1,
            }],
            meta: { from_date: '2025-10-01', count: 1 },
          },
        }),
      } as Response);

    const contact = await fetchContactById('adtech-1');

    expect(contact?.status).toBe(CustomerStatus.INACTIVE);
  });

  it('refreshes the viewer-scoped Daily Call classification before applying it to Customer Data', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      // A prior Daily Call request from another viewer did not include Adtech.
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({ data: { items: [], meta: { from_date: '2025-10-01', count: 0 } } }),
      } as Response)
      // Customer Data itself includes the customer.
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{ session_id: 'adtech-1', company: 'AdTech Engineering', status: 1 }],
            meta: { total_pages: 1 },
          },
        }),
      } as Response)
      // The current viewer's Daily Call result correctly identifies Adtech as recovery.
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{
              id: 'adtech-1',
              list_category: 'recovery',
              last_purchase_date_raw: '2025-07-08',
              priority_transaction_count: 0,
              ledger_transaction_count: 1,
            }],
            meta: { from_date: '2025-10-01', count: 1 },
          },
        }),
      } as Response);

    await fetchDailyCallMasterList();
    const contacts = await fetchContacts();

    expect(contacts[0].status).toBe(CustomerStatus.INACTIVE);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('uses the selected staff account ID for customer-agent reassignment', () => {
    expect(mapContactUpdatesToApi({
      assignedAgentId: '63',
      salesman: 'Sales Agent Demo',
    })).toEqual({ sales_person_id: '63' });
  });

  it('sends all 400 selected customer IDs in one reassignment request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { updated: true, updated_count: 400 } }),
    } as Response);
    const customerIds = Array.from({ length: 400 }, (_, index) => `customer-${index + 1}`);

    await bulkUpdateContacts(customerIds, {
      assignedAgentId: '63',
      salesman: 'Sales Agent Demo',
    });

    const request = fetchSpy.mock.calls[0];
    const body = JSON.parse(String((request[1] as RequestInit).body));
    expect(body.session_ids).toEqual(customerIds);
    expect(body.updates).toEqual({ sales_person_id: '63' });
  });

  it('does not let the master daily call list serve a pre-save cache after updateContact succeeds', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{ id: 'blocked-1', shop_name: 'Blocked Shop', customer_status: 4, debt_type: 'Bad' }],
            meta: { from_date: '2025-10-01', count: 1 },
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({ data: { id: 'blocked-1' } }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: {
            items: [{ id: 'blocked-1', shop_name: 'Active Again Shop', customer_status: 1, debt_type: 'Good' }],
            meta: { from_date: '2025-10-01', count: 1 },
          },
        }),
      } as Response);

    const beforeSave = await fetchDailyCallMasterList({ fromDate: '2025-10-01' });
    expect(beforeSave.items[0]).toMatchObject({ shopName: 'Blocked Shop', debtType: 'Bad' });

    await updateContact('blocked-1', { status: CustomerStatus.ACTIVE });

    const afterSave = await fetchDailyCallMasterList({ fromDate: '2025-10-01' });

    expect(afterSave.items[0]).toMatchObject({ shopName: 'Active Again Shop', debtType: 'Good' });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.mock.calls[2][0])).toContain('/daily-call-monitoring/master-list?');
  });

  it('uses the customer soft-delete route with the current main context', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { deleted: true, session_id: 'customer-1' } }),
    } as Response);

    await deleteCustomer('customer-1');

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/customer-database/customer-1?main_id=1'),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('Daily Call customer profile', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('loads the complete profile through the assigned-customer endpoint', async () => {
    localStorage.setItem('local_api_auth_session', JSON.stringify({
      token: 'profile-token',
      context: { main_userid: 42, user: { id: 7, main_userid: 42 } },
      userProfile: { id: '7', main_userid: 42 },
    }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { session_id: 'contact-1', company: 'Test Shop', business_line: 'Diesel Injection' } }),
    } as Response);

    const contact = await fetchContactForDailyCall('contact-1');

    expect(contact).toMatchObject({ id: 'contact-1', company: 'Test Shop', businessLine: 'Diesel Injection' });
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/daily-call-monitoring/customers/contact-1/profile?main_id=42');
  });
});

describe('customer since mapping', () => {
  it('maps Customer Since from the relationship-start date, not epoch dealership-since', () => {
    const contact = mapApiCustomerToContact({
      session_id: '42594401020200807132631',
      company: '3JDS CALIBRATION CENTER',
      since: '2019-05-24',
      dealer_since: '1970-01-01',
      date_registered: '2020/09/22 06:36:11',
    });

    expect(contact.customerSince).toBe('2019-05-24');
    expect(contact.dealershipSince).toBe('');
  });

  it('leaves Customer Since empty when the relationship-start date is missing', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-empty',
      dealer_since: '1970-01-01',
      date_registered: '2020/09/22 06:36:11',
    });

    expect(contact.customerSince).toBe('');
    expect(contact.dealershipSince).toBe('');
  });

  it('writes Customer Since to since and Dealership Since to dealer_since', () => {
    const payload = mapContactPayloadToApi({
      company: '3JDS CALIBRATION CENTER',
      customerSince: '2019-05-24',
      dealershipSince: '',
    });

    expect(payload.since).toBe('2019-05-24');
    expect(payload.dealer_since).toBe('');
  });

  it('sends Customer Since updates without writing dealership since', () => {
    expect(mapContactUpdatesToApi({ customerSince: '2019-05-24' })).toEqual({
      since: '2019-05-24',
    });
  });

  it('does not send Unix epoch as dealership since', () => {
    const payload = mapContactPayloadToApi({
      dealershipSince: '1970-01-01',
    });

    expect(payload.dealer_since).toBe('');
  });

  it('keeps a real Dealership Since date', () => {
    const contact = mapApiCustomerToContact({
      session_id: 'cust-dealer',
      since: '2019-05-24',
      dealer_since: '2021-01-01',
    });

    expect(contact.customerSince).toBe('2019-05-24');
    expect(contact.dealershipSince).toBe('2021-01-01');
  });
});

describe('customer standing round-trip', () => {
  it('saving Status Active on a Blacklisted customer reloads as Active', () => {
    const loaded = mapApiCustomerToContact({
      session_id: 'sess-standing',
      company: 'Standing Co',
      status: 1,
      debt_type: 'Bad',
      profile_type: 'Old',
    });
    expect(loaded.status).toBe(CustomerStatus.BLACKLISTED);

    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.ACTIVE,
      debtType: loaded.debtType,
    });

    expect(reloadStanding(patch)).toBe(CustomerStatus.ACTIVE);
  });

  it('saving Status Blacklisted on an Active customer reloads as Blacklisted', () => {
    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.BLACKLISTED,
      debtType: 'Good',
    });

    expect(reloadStanding(patch)).toBe(CustomerStatus.BLACKLISTED);
  });

  it('saving Status Blacklisted does not rewrite profile type or verification unless explicitly requested', () => {
    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.BLACKLISTED,
      debtType: 'Good',
    });

    expect(patch).toMatchObject({
      status: 1,
      debt_type: 'Bad',
    });
    expect(patch).not.toHaveProperty('profile_type');
    expect(patch).not.toHaveProperty('verification');
  });

  it('saving Status Inactive on a Blacklisted customer reloads as Inactive', () => {
    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.INACTIVE,
      debtType: 'Bad',
    });

    expect(reloadStanding(patch)).toBe(CustomerStatus.INACTIVE);
  });

  it('saving Status Prospective on a Blacklisted customer reloads as Prospective', () => {
    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.PROSPECTIVE,
      debtType: 'Bad',
    });

    expect(reloadStanding(patch)).toBe(CustomerStatus.PROSPECTIVE);
  });

  it('saving Status Verified Prospect on a Blacklisted customer reloads as Verified Prospect', () => {
    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.VERIFIED_PROSPECT,
      debtType: 'Bad',
    });

    expect(reloadStanding(patch)).toBe(CustomerStatus.VERIFIED_PROSPECT);
  });

  it('saving Status Active without a Debt Type field still reloads as Active', () => {
    const patch = mapContactUpdatesToApi({
      status: CustomerStatus.ACTIVE,
    });

    expect(reloadStanding(patch)).toBe(CustomerStatus.ACTIVE);
  });

  it('create payload for Status Active does not keep a Bad debt type as Blacklisted', () => {
    const payload = mapContactPayloadToApi({
      company: 'Standing Co',
      status: CustomerStatus.ACTIVE,
      debtType: 'Bad',
    });

    expect(reloadStanding(payload)).toBe(CustomerStatus.ACTIVE);
  });
});

describe('incident report transaction refs', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('collapses purchase-history item lines into one entry per document', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({
        data: {
          items: [
            { source_type: 'ORDER SLIP', source_refno: 'R1', source_no: 'N-D39375', ldate: '2026-10-20', lqty: 1, lprice: 2300, line_id: 1 },
            { source_type: 'ORDER SLIP', source_refno: 'R1', source_no: 'N-D39375', ldate: '2026-10-20', lqty: 2, lprice: 1840, line_id: 2 },
            { source_type: 'ORDER SLIP', source_refno: 'R1', source_no: 'N-D39375', ldate: '2026-10-20', lqty: 1, lprice: 7000, line_id: 3 },
            { source_type: 'INVOICE', source_refno: 'R2', source_no: 'INV-1', ldate: '2026-10-19', lqty: 1, lprice: 500, line_id: 4 },
          ],
        },
      }),
    } as unknown as Response);

    const transactions = await fetchContactTransactions('customer-1');

    expect(transactions).toEqual([
      expect.objectContaining({ number: 'N-D39375', type: 'order_slip', amount: 12980 }),
      expect.objectContaining({ number: 'INV-1', type: 'invoice', amount: 500 }),
    ]);
  });
});
