import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DailyCollectionEntryView from '../DailyCollectionEntryView';
import { dailyCollectionService } from '../../services/dailyCollectionService';

const localAuthState = vi.hoisted(() => ({
  session: {
    userProfile: { id: 'staff-1', role: 'Staff' },
    context: { permissions: { web: [] } },
  },
  restore: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../services/dailyCollectionService', async () => {
  const actual = await vi.importActual<typeof import('../../services/dailyCollectionService')>(
    '../../services/dailyCollectionService',
  );
  return {
    ...actual,
    dailyCollectionService: {
      listCollections: vi.fn(),
      getCollection: vi.fn(),
      getCollectionItems: vi.fn(),
      getApproverLogs: vi.fn(),
      getCustomers: vi.fn(),
      getUnpaidTransactions: vi.fn(),
      addPayment: vi.fn(),
      postItems: vi.fn(),
      deleteCollection: vi.fn(),
      deleteItem: vi.fn(),
      updateItem: vi.fn(),
      getBookmark: vi.fn(),
      setBookmark: vi.fn(),
    },
  };
});

vi.mock('../../services/localAuthService', () => ({
  getLocalAuthSession: () => localAuthState.session,
  restoreLocalAuthSession: localAuthState.restore,
}));

vi.mock('../../services/notificationLocalApiService', () => ({
  dispatchWorkflowNotification: vi.fn(),
  markNotificationsAsReadByEntityKey: vi.fn(),
}));

describe('DailyCollectionEntryView scrolling', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    localAuthState.session = {
      userProfile: { id: 'staff-1', role: 'Staff' },
      context: { permissions: { web: [] } },
    };
    localAuthState.restore.mockResolvedValue(null);
    vi.mocked(dailyCollectionService.listCollections).mockResolvedValue(
      Array.from({ length: 20 }, (_, index) => ({
        lrefno: `REF-${index + 1}`,
        lcolection_no: `DCR-${index + 1}`,
        lstatus: 'Pending',
        ldatetime: '2026-08-04',
        total_amt: index + 1,
        created_by: 'staff-1',
        approved_by: '',
      })),
    );
    vi.mocked(dailyCollectionService.getCollection).mockResolvedValue({
      lrefno: 'REF-1',
      lcolection_no: 'DCR-1',
      lstatus: 'Pending',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: '',
    });
    vi.mocked(dailyCollectionService.getCollectionItems).mockResolvedValue(
      Array.from({ length: 30 }, (_, index) => ({
        lid: index + 1,
        lrefno: 'REF-1',
        lcustomer: `customer-${index + 1}`,
        lcustomer_fname: `Customer ${index + 1}`,
        lcustomer_lname: '',
        ltype: 'Cash',
        lbank: '',
        lchk_no: '',
        lchk_date: '',
        lamt: index + 1,
        lstatus: 'Pending',
        lremarks: '',
        lcollect_date: '2026-08-04',
        lpost: 0,
        lcollection_status: 'Pending',
        ltransaction_no: `INV-${index + 1}`,
      })),
    );
    vi.mocked(dailyCollectionService.getApproverLogs).mockResolvedValue([]);
    vi.mocked(dailyCollectionService.getCustomers).mockResolvedValue([]);
    vi.mocked(dailyCollectionService.getUnpaidTransactions).mockResolvedValue([]);
    vi.mocked(dailyCollectionService.addPayment).mockResolvedValue();
    vi.mocked(dailyCollectionService.postItems).mockResolvedValue();
    vi.mocked(dailyCollectionService.deleteCollection).mockResolvedValue();
    vi.mocked(dailyCollectionService.deleteItem).mockResolvedValue();
    vi.mocked(dailyCollectionService.updateItem).mockResolvedValue(null);
    vi.mocked(dailyCollectionService.getBookmark).mockResolvedValue(null);
    vi.mocked(dailyCollectionService.setBookmark).mockResolvedValue(null);
  });

  it('restores, moves and clears the user\'s stop point on a payment line (case 59)', async () => {
    vi.mocked(dailyCollectionService.getBookmark).mockResolvedValueOnce(3);
    vi.mocked(dailyCollectionService.setBookmark).mockResolvedValueOnce(5).mockResolvedValueOnce(null);
    render(<DailyCollectionEntryView />);

    expect(await screen.findByText(/Stopped at Customer 3/)).toBeInTheDocument();
    expect(dailyCollectionService.getBookmark).toHaveBeenCalledWith('REF-1');
    const marked = screen.getAllByRole('button', { name: 'Remove stop point' });
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveAttribute('aria-pressed', 'true');

    const row5 = screen.getByText('Customer 5').closest('tr') as HTMLElement;
    fireEvent.click(within(row5).getByRole('button', { name: 'Mark as stop point' }));
    expect(await screen.findByText(/Stopped at Customer 5/)).toBeInTheDocument();
    expect(dailyCollectionService.setBookmark).toHaveBeenNthCalledWith(1, 'REF-1', 5);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(screen.queryByText(/Stopped at/)).not.toBeInTheDocument());
    expect(dailyCollectionService.setBookmark).toHaveBeenNthCalledWith(2, 'REF-1', null);
  });

  it('shows the Daily Collection Entry title and accountable agent or account on each DCR', async () => {
    render(<DailyCollectionEntryView />);

    await waitFor(() => expect(screen.getByText('DCR-20')).toBeInTheDocument());
    expect(screen.getByText('Agent / Account')).toBeInTheDocument();
    expect(screen.getAllByText('staff-1').length).toBeGreaterThan(0);
    expect(screen.getByText('Daily Collection Entry')).toBeInTheDocument();
  });

  it('shows payment-line selection and allows posting for a DCR that is not yet posted', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_post: true },
          pages: { 'Daily Collection Entry': { can_post: true } },
        },
      },
      context: { permissions: { web: [] } },
    };

    render(<DailyCollectionEntryView />);
    await screen.findByText('Customer 1');

    const row = screen.getByText('Customer 1').closest('tr');
    expect(row).toBeTruthy();
    fireEvent.click(within(row as HTMLElement).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Post Selected' }));

    await waitFor(() => {
      expect(dailyCollectionService.postItems).toHaveBeenCalledWith('REF-1', [1]);
    });
  });

  it('allows posting an eligible customer line when the DCR header is already Posted', async () => {
    Object.assign(localAuthState.session.userProfile, {
      action_permissions: {
        global: { can_post: true },
        pages: { 'Daily Collection Entry': { can_post: true } },
      },
    });
    vi.mocked(dailyCollectionService.listCollections).mockResolvedValue([{
      lrefno: 'REF-POSTED',
      lcolection_no: 'DCR-POSTED',
      lstatus: 'Posted',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    }]);
    vi.mocked(dailyCollectionService.getCollection).mockResolvedValue({
      lrefno: 'REF-POSTED',
      lcolection_no: 'DCR-POSTED',
      lstatus: 'Posted',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    });
    vi.mocked(dailyCollectionService.getCollectionItems).mockResolvedValue([{
      lid: 12,
      lrefno: 'REF-POSTED',
      lcustomer: 'customer-12',
      lcustomer_fname: 'Eligible Customer',
      lcustomer_lname: '',
      ltype: 'Cash',
      lbank: '',
      lchk_no: '',
      lchk_date: '',
      lamt: 100,
      lstatus: 'Pending',
      lremarks: '',
      lcollect_date: '2026-08-04',
      lpost: 0,
      lcollection_status: 'Pending',
      ltransaction_no: 'INV-12',
      created_at: '2026-08-04T00:00:00Z',
    }]);

    render(<DailyCollectionEntryView />);
    const row = (await screen.findByText('Eligible Customer')).closest('tr');
    expect(row).toBeTruthy();
    fireEvent.click(within(row as HTMLElement).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Post Selected' }));

    await waitFor(() => {
      expect(dailyCollectionService.postItems).toHaveBeenCalledWith('REF-POSTED', [12]);
    });
  });

  it('deletes a single double-posted payment line without deleting the whole report', async () => {
    Object.assign(localAuthState.session.userProfile, {
      action_permissions: {
        global: { can_delete: true, can_post: true },
        pages: { 'Daily Collection Entry': { can_delete: true, can_post: true } },
      },
    });
    const header = {
      lrefno: 'REF-POSTED',
      lcolection_no: 'DCR-POSTED',
      lstatus: 'Posted',
      ldatetime: '2026-08-04',
      total_amt: 300,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    };
    const line = (lid: number, name: string, posted: boolean) => ({
      lid,
      lrefno: 'REF-POSTED',
      lcustomer: `customer-${lid}`,
      lcustomer_fname: name,
      lcustomer_lname: '',
      ltype: 'Cash',
      lbank: '',
      lchk_no: '',
      lchk_date: '',
      lamt: 100,
      lstatus: 'Received',
      lremarks: '',
      lcollect_date: '2026-08-04',
      lpost: posted ? 1 : 0,
      lcollection_status: posted ? 'Posted' : 'Pending',
      ltransaction_no: '',
      created_at: '2026-08-04T00:00:00Z',
    });
    vi.mocked(dailyCollectionService.listCollections).mockResolvedValue([header]);
    vi.mocked(dailyCollectionService.getCollection).mockResolvedValue(header);
    vi.mocked(dailyCollectionService.getCollectionItems).mockResolvedValue([
      line(21, 'Original Posting', true),
      line(22, 'Duplicate Posting', true),
      line(23, 'Unposted Line', false),
    ]);

    render(<DailyCollectionEntryView />);
    const duplicateRow = (await screen.findByText('Duplicate Posting')).closest('tr') as HTMLElement;
    fireEvent.click(within(duplicateRow).getByRole('button', { name: /Delete payment line Duplicate Posting/ }));
    expect(await screen.findByText(/posted payment line from the collection report and the customer ledger/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(dailyCollectionService.deleteItem).toHaveBeenCalledWith(22);
    });
    expect(dailyCollectionService.deleteItem).toHaveBeenCalledTimes(1);
    expect(dailyCollectionService.deleteCollection).not.toHaveBeenCalled();
  });

  it('never re-posts an already posted line selected together with unposted lines', async () => {
    Object.assign(localAuthState.session.userProfile, {
      action_permissions: {
        global: { can_delete: true, can_post: true },
        pages: { 'Daily Collection Entry': { can_delete: true, can_post: true } },
      },
    });
    const baseLine = {
      lrefno: 'REF-1',
      lcustomer_lname: '',
      ltype: 'Cash',
      lbank: '',
      lchk_no: '',
      lchk_date: '',
      lamt: 100,
      lstatus: 'Received',
      lremarks: '',
      lcollect_date: '2026-08-04',
      ltransaction_no: '',
      created_at: '2026-08-04T00:00:00Z',
    };
    vi.mocked(dailyCollectionService.getCollectionItems).mockResolvedValue([
      { ...baseLine, lid: 31, lcustomer: 'customer-31', lcustomer_fname: 'Already Posted', lpost: 1, lcollection_status: 'Posted' },
      { ...baseLine, lid: 32, lcustomer: 'customer-32', lcustomer_fname: 'Not Posted', lpost: 0, lcollection_status: 'Pending' },
    ]);

    render(<DailyCollectionEntryView />);
    for (const name of ['Already Posted', 'Not Posted']) {
      const row = (await screen.findByText(name)).closest('tr') as HTMLElement;
      fireEvent.click(within(row).getByRole('checkbox'));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Post Selected' }));

    await waitFor(() => {
      expect(dailyCollectionService.postItems).toHaveBeenCalledWith('REF-1', [32]);
    });
  });

  it('allows deleting a posted DCR after confirming the permanent whole-report deletion', async () => {
    Object.assign(localAuthState.session.userProfile, {
        action_permissions: {
          global: { can_delete: true },
          pages: { 'Daily Collection Entry': { can_delete: true } },
        },
    });
    vi.mocked(dailyCollectionService.listCollections).mockResolvedValue([{
      lrefno: 'REF-POSTED',
      lcolection_no: 'DCR-POSTED',
      lstatus: 'Posted',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    }]);
    vi.mocked(dailyCollectionService.getCollection).mockResolvedValueOnce({
      lrefno: 'REF-POSTED',
      lcolection_no: 'DCR-POSTED',
      lstatus: 'Posted',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    });

    render(<DailyCollectionEntryView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Collection Report' }));
    expect((await screen.findAllByText('DCR-POSTED')).length).toBeGreaterThan(0);
    expect(await screen.findByText(/all associated data cannot be recovered/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Permanently' }));

    await waitFor(() => {
      expect(dailyCollectionService.deleteCollection).toHaveBeenCalledWith('REF-POSTED');
    });
  });

  it('protects the collection date without Backdated posting while keeping check dates editable', async () => {
    render(<DailyCollectionEntryView />);
    await waitFor(() => expect(screen.getAllByText('DCR-1').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('DCR-1')[0]);
    await waitFor(() => expect(screen.getByText('Collection Date')).toBeInTheDocument());

    const collectionDateLabel = screen.getByText('Collection Date');
    const collectionDateInput = collectionDateLabel.parentElement?.querySelector('input[type="date"]');
    expect(collectionDateInput).toBeTruthy();
    expect(collectionDateInput).toBeDisabled();

    const checkDateInputs = Array.from(document.querySelectorAll('input[type="date"]'))
      .filter((input) => input !== collectionDateInput);
    expect(checkDateInputs).toHaveLength(1);
    expect(checkDateInputs[0]).toBeEnabled();
  });

  it('refreshes granted Edit and Backdated posting permissions when the page opens', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_add: true, can_edit: false },
          pages: { 'Daily Collection Entry': { can_add: true, can_edit: false } },
          can_backdate: false,
        },
      },
      context: { permissions: { web: [] } },
    };
    localAuthState.restore.mockImplementation(async () => {
      localAuthState.session = {
        userProfile: {
          id: 'staff-1',
          role: 'Staff',
          action_permissions: {
            global: { can_add: true, can_edit: true },
            pages: { 'Daily Collection Entry': { can_add: true, can_edit: true } },
            can_backdate: true,
          },
        },
        context: { permissions: { web: [] } },
      };
      return null;
    });

    render(<DailyCollectionEntryView />);

    const collectionDateLabel = await screen.findByText('Collection Date');
    const collectionDateInput = collectionDateLabel.parentElement?.querySelector('input[type="date"]');
    expect(collectionDateInput).toBeTruthy();
    await waitFor(() => expect(collectionDateInput).not.toBeDisabled());
  });

  it('accepts a future check date while adding a backdated collection payment', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_add: true },
          pages: { 'Daily Collection Entry': { can_add: true } },
          can_backdate: true,
        },
      },
      context: { permissions: { web: [] } },
    };
    vi.mocked(dailyCollectionService.getCustomers).mockResolvedValue([
      { id: 'customer-backdated', code: 'CB-1', company: 'Backdated Customer' },
    ]);

    render(<DailyCollectionEntryView />);
    fireEvent.click((await screen.findAllByText('DCR-1'))[0]);

    const collectionDateLabel = await screen.findByText('Collection Date');
    const collectionDateInput = collectionDateLabel.parentElement?.querySelector('input[type="date"]');
    expect(collectionDateInput).toBeTruthy();
    fireEvent.change(collectionDateInput as HTMLInputElement, { target: { value: '2024-01-04' } });
    const checkDateInput = Array.from(document.querySelectorAll('input[type="date"]'))
      .find((input) => input !== collectionDateInput);
    expect(checkDateInput).toBeTruthy();
    fireEvent.change(checkDateInput as HTMLInputElement, { target: { value: '2027-03-15' } });
    const customerInput = await screen.findByPlaceholderText('Search customer');
    fireEvent.change(customerInput, { target: { value: 'Backdated Customer' } });
    fireEvent.click(await screen.findByText((_, element) => (
      element?.tagName === 'DIV' && element.textContent === 'Backdated Customer'
    )));
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '100.00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Customer' }));

    await waitFor(() => {
      expect(dailyCollectionService.addPayment).toHaveBeenCalledWith(
        'REF-1',
        expect.objectContaining({
          customerId: 'customer-backdated',
          collectDate: '2024-01-04',
          checkDate: '2027-03-15',
          amount: 100,
        }),
      );
    });
  });

  it('lets a user with Edit permission correct an unposted payment line', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_edit: true },
          pages: { 'Daily Collection Entry': { can_edit: true } },
        },
      },
      context: { permissions: { web: [] } },
    };

    render(<DailyCollectionEntryView />);

    const [editButton] = await screen.findAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButton);

    const amountInput = screen.getByDisplayValue('1');
    fireEvent.change(amountInput, { target: { value: '99.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(dailyCollectionService.updateItem).toHaveBeenCalledWith(
        expect.objectContaining({ lid: 1 }),
        expect.objectContaining({ amount: 99.5, type: 'Cash', status: 'Pending' }),
      );
    });
  });

  it('only offers bounce or cancel statuses on a bounced posted payment line', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_edit: true },
          pages: { 'Daily Collection Entry': { can_edit: true } },
        },
      },
      context: { permissions: { web: [] } },
    };
    const header = {
      lrefno: 'REF-BOUNCE',
      lcolection_no: 'DCR-BOUNCE',
      lstatus: 'Posted',
      ldatetime: '2026-08-04',
      total_amt: 100,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    };
    vi.mocked(dailyCollectionService.listCollections).mockResolvedValue([header]);
    vi.mocked(dailyCollectionService.getCollection).mockResolvedValue(header);
    vi.mocked(dailyCollectionService.getCollectionItems).mockResolvedValue([{
      lid: 41,
      lrefno: 'REF-BOUNCE',
      lcustomer: 'customer-41',
      lcustomer_fname: 'Bounced Customer',
      lcustomer_lname: '',
      ltype: 'Check',
      lbank: 'PBB',
      lchk_no: '12202',
      lchk_date: '2026-08-04',
      lamt: 100,
      lstatus: '1st Bounce',
      lremarks: 'BOUNCED CHECK',
      lcollect_date: '2026-08-04',
      lpost: 1,
      lcollection_status: 'Posted',
      ltransaction_no: '',
      created_at: '2026-08-04T00:00:00Z',
    }]);

    render(<DailyCollectionEntryView />);
    const row = (await screen.findByText('Bounced Customer')).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));

    const statusSelect = within(row).getByDisplayValue('1st Bounce') as HTMLSelectElement;
    expect(Array.from(statusSelect.options).map((option) => option.value)).toEqual(['1st Bounce', '2nd Bounce', 'Cancelled']);
  });

  it('lets a user change the customer on an unposted payment line', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_edit: true },
          pages: { 'Daily Collection Entry': { can_edit: true } },
        },
      },
      context: { permissions: { web: [] } },
    };
    vi.mocked(dailyCollectionService.getCustomers).mockImplementation(async (search) => (
      search === 'Correct Customer'
        ? [{ id: 'customer-2', code: 'C-2', company: 'Correct Customer' }]
        : []
    ));
    vi.mocked(dailyCollectionService.getUnpaidTransactions).mockResolvedValue([{
      lrefno: 'INV-REF-2',
      linvoice_no: 'INV-2',
      totalAmount: 200,
      transactionType: 'Invoice',
    }]);
    vi.mocked(dailyCollectionService.updateItem).mockResolvedValue({
      lid: 1,
      lrefno: 'REF-1',
      lcustomer: 'customer-2',
      lcustomer_fname: 'Correct Customer',
      lcustomer_lname: 'C-2',
      ltype: 'Cash',
      lbank: '',
      lchk_no: '',
      lchk_date: '',
      lamt: 1,
      lstatus: 'Pending',
      lremarks: '',
      lcollect_date: '2026-08-04',
      created_at: '',
      lpost: 0,
      lcollection_status: 'Pending',
      ltransaction_no: 'INV-2',
    });

    render(<DailyCollectionEntryView />);

    fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]);
    const customerInput = screen.getByDisplayValue('Customer 1');
    fireEvent.change(customerInput, { target: { value: 'Correct Customer' } });
    fireEvent.click(await screen.findByText('Correct Customer'));
    fireEvent.click(await screen.findByRole('button', { name: /select transaction no/i }));
    fireEvent.click(await within(await screen.findByRole('listbox')).findByText('INV-2'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Correct Customer')).toBeInTheDocument();

    await waitFor(() => {
      expect(dailyCollectionService.updateItem).toHaveBeenCalledWith(
        expect.objectContaining({ lid: 1 }),
        expect.objectContaining({
          customerId: 'customer-2',
          transactions: [{
            transaction_type: 'Invoice',
            transaction_refno: 'INV-REF-2',
            transaction_no: 'INV-2',
            transaction_amount: 200,
          }],
        }),
      );
    });
    const updatedRow = (await screen.findByText('Correct Customer')).closest('tr');
    expect(updatedRow).toBeTruthy();
    expect(within(updatedRow as HTMLElement).getByText('INV-2')).toBeInTheDocument();
  });

  it('shows the persisted payment line returned by the save request', async () => {
    localAuthState.session = {
      userProfile: {
        id: 'staff-1',
        role: 'Staff',
        action_permissions: {
          global: { can_edit: true },
          pages: { 'Daily Collection Entry': { can_edit: true } },
        },
      },
      context: { permissions: { web: [] } },
    };
    vi.mocked(dailyCollectionService.updateItem).mockResolvedValue({
      lid: 1,
      lrefno: 'REF-1',
      lcustomer: 'customer-1',
      lcustomer_fname: 'Saved Customer',
      lcustomer_lname: '',
      ltype: 'Cash',
      lbank: '',
      lchk_no: '',
      lchk_date: '',
      lamt: 99.5,
      lstatus: 'Received',
      lremarks: 'Saved remark',
      lcollect_date: '2026-08-04',
      lpost: 0,
      lcollection_status: 'Pending',
      ltransaction_no: 'INV-1',
    });

    render(<DailyCollectionEntryView />);

    const [editButton] = await screen.findAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButton);
    fireEvent.change(screen.getByDisplayValue('1'), { target: { value: '99.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('Saved remark')).toBeInTheDocument());
    expect(screen.getByText('₱99.50')).toBeInTheDocument();
  });

  it('provides vertical scrolling for the page, record list, and detail rows', async () => {
    render(<DailyCollectionEntryView />);

    const pageScroller = screen.getByTestId('daily-collection-scroll-container');
    expect(pageScroller).toHaveClass('h-full', 'min-h-0', 'overflow-y-auto');
    expect(screen.getByTestId('daily-collection-list-scroll')).toHaveClass('overflow-y-auto');

    await waitFor(() => expect(screen.getByText('DCR-20')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Customer 30')).toBeInTheDocument());

    expect(screen.getByTestId('daily-collection-detail-scroll')).toHaveClass(
      'overflow-y-auto',
      'overflow-x-auto',
    );
    expect(screen.getByTestId('daily-collection-detail-scroll').querySelector('table')).toHaveClass(
      'w-full',
      'min-w-[1450px]',
      'table-fixed',
    );
    expect(screen.getByText('INV-30')).toBeInTheDocument();
  });

  it('shows the print action only after a DCR is approved', async () => {
    vi.mocked(dailyCollectionService.listCollections).mockResolvedValueOnce([{
      lrefno: 'REF-APPROVED',
      lcolection_no: 'DCR-APPROVED',
      lstatus: 'Approved',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    }]);
    vi.mocked(dailyCollectionService.getCollection).mockResolvedValueOnce({
      lrefno: 'REF-APPROVED',
      lcolection_no: 'DCR-APPROVED',
      lstatus: 'Approved',
      ldatetime: '2026-08-04',
      total_amt: 465,
      created_by: 'staff-1',
      approved_by: 'staff-2',
    });
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);

    render(<DailyCollectionEntryView />);

    const printButton = await screen.findByRole('button', { name: 'Print DCR' });
    expect(printButton).toHaveAttribute('title', 'Print approved DCR');
    fireEvent.click(printButton);
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });

  it('searches the full customer directory from the Daily Collection picker', async () => {
    vi.mocked(dailyCollectionService.getCustomers).mockImplementation(async (search) => (
      search === 'Bespoke'
        ? [{ id: 'customer-701', code: 'C-701', company: 'Bespoke Garage' }]
        : []
    ));

    render(<DailyCollectionEntryView />);

    const customerInput = await screen.findByPlaceholderText('Search customer');
    fireEvent.change(customerInput, { target: { value: 'Bespoke' } });

    await waitFor(() => {
      expect(dailyCollectionService.getCustomers).toHaveBeenCalledWith('Bespoke');
    });

    fireEvent.click(await screen.findByText((_, element) => (
      element?.tagName === 'DIV' && element.textContent === 'Bespoke Garage'
    )));
    expect(customerInput).toHaveValue('Bespoke Garage');
    await waitFor(() => {
      expect(dailyCollectionService.getUnpaidTransactions).toHaveBeenCalledWith('customer-701');
    });
  });
});
