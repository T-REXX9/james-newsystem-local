import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import CustomerFacebookProfiles from '../CustomerFacebookProfiles';
import {
  fetchCustomerFacebookProfiles,
  fetchMessengerConversations,
  linkCustomerFacebookProfile,
  unlinkCustomerFacebookProfile,
} from '../../services/messengerInboxService';

vi.mock('../../services/messengerInboxService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/messengerInboxService')>()),
  fetchCustomerFacebookProfiles: vi.fn(),
  fetchMessengerConversations: vi.fn(),
  linkCustomerFacebookProfile: vi.fn(),
  unlinkCustomerFacebookProfile: vi.fn(),
}));

const access = vi.hoisted(() => ({ inbox: true, edit: true }));
vi.mock('../../utils/actionPermissions', () => ({
  canViewPage: () => access.inbox,
  canPerformAction: () => access.edit,
}));
const toastMock = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('../ToastProvider', () => ({ useToast: () => toastMock }));

const person = (id: number, message: string, linked: string | null = null) => ({
  id, customer_name: 'Maria Santos', linked_customer_name: linked, profile_pic: null, last_message_text: message,
  last_message_at: null, last_customer_message_at: null, reply_window_ends_at: null, unread_count: 0,
});

describe('CustomerFacebookProfiles', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    Object.assign(access, { inbox: true, edit: true });
    vi.mocked(fetchCustomerFacebookProfiles).mockResolvedValue([]);
    vi.mocked(fetchMessengerConversations).mockResolvedValue({
      connected: true,
      conversations: [person(4, 'Magkano po?'), person(5, 'Meron pa?', 'Ana Motors')],
    });
  });

  it('tells people with the same name apart and links the chosen one', async () => {
    vi.mocked(linkCustomerFacebookProfile).mockResolvedValue([person(4, 'Magkano po?', 'My Shop')]);
    render(<CustomerFacebookProfiles customerId="C1" />);

    await userEvent.click(await screen.findByRole('button', { name: /Link a Facebook profile/ }));
    expect(await screen.findByText('Linked to Ana Motors · Meron pa?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Magkano po\?/ }));

    expect(linkCustomerFacebookProfile).toHaveBeenCalledWith('C1', 4);
    expect(await screen.findByRole('button', { name: 'Remove Facebook profile Maria Santos' })).toBeInTheDocument();
  });

  it('keeps results the server matched inside an older message', async () => {
    render(<CustomerFacebookProfiles customerId="C1" />);
    await userEvent.click(await screen.findByRole('button', { name: /Link a Facebook profile/ }));
    await userEvent.type(screen.getByPlaceholderText('Search name or message'), 'injector');

    await waitFor(() => expect(fetchMessengerConversations).toHaveBeenLastCalledWith('injector'));
    expect(await screen.findByText('Magkano po?')).toBeInTheDocument();
  });

  it('shows who already has the profile', async () => {
    vi.mocked(linkCustomerFacebookProfile).mockRejectedValue(new Error('This Facebook profile is already linked to Ana Motors. Remove it there first.'));
    render(<CustomerFacebookProfiles customerId="C1" />);
    await userEvent.click(await screen.findByRole('button', { name: /Link a Facebook profile/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Linked to Ana Motors/ }));

    await waitFor(() => expect(toastMock.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.stringContaining('Ana Motors') })));
  });

  it('removes a linked profile', async () => {
    vi.mocked(fetchCustomerFacebookProfiles).mockResolvedValue([person(4, 'Magkano po?', 'My Shop')]);
    vi.mocked(unlinkCustomerFacebookProfile).mockResolvedValue([]);
    render(<CustomerFacebookProfiles customerId="C1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Facebook profile Maria Santos' }));

    expect(unlinkCustomerFacebookProfile).toHaveBeenCalledWith('C1', 4);
    expect(await screen.findByRole('button', { name: /Link a Facebook profile/ })).toBeInTheDocument();
  });

  it('is read-only without the edit right and hidden without the inbox grant', async () => {
    access.edit = false;
    vi.mocked(fetchCustomerFacebookProfiles).mockResolvedValue([person(4, 'Magkano po?', 'My Shop')]);
    const { unmount } = render(<CustomerFacebookProfiles customerId="C1" />);
    expect(await screen.findByText('Maria Santos')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();

    access.inbox = false;
    render(<CustomerFacebookProfiles customerId="C1" />);
    expect(screen.queryByText('Facebook Profile')).not.toBeInTheDocument();
    expect(fetchCustomerFacebookProfiles).toHaveBeenCalledTimes(1);
  });
});
