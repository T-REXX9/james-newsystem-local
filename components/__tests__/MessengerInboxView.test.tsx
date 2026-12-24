import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MessengerInboxView from '../MessengerInboxView';
import {
  fetchMessengerConversations,
  fetchMessengerThread,
  markMessengerConversationRead,
  sendMessengerReply,
} from '../../services/messengerInboxService';

vi.mock('../../services/messengerInboxService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/messengerInboxService')>();
  return {
    ...actual,
    fetchMessengerConversations: vi.fn(),
    fetchMessengerThread: vi.fn(),
    sendMessengerReply: vi.fn(),
    markMessengerConversationRead: vi.fn(),
  };
});

const permissions = vi.hoisted(() => ({ canAdd: true }));
vi.mock('../../utils/actionPermissions', () => ({
  canPerformAction: (action: string) => (action === 'can_add' ? permissions.canAdd : true),
}));

const toastMock = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('../MessengerHistoryImport', () => ({ default: () => <button type="button">Import past conversations</button> }));
vi.mock('../ToastProvider', () => ({ useToast: () => toastMock }));

const mockedList = vi.mocked(fetchMessengerConversations);
const mockedThread = vi.mocked(fetchMessengerThread);
const mockedSend = vi.mocked(sendMessengerReply);
const mockedRead = vi.mocked(markMessengerConversationRead);

const staffUser = { id: '2', user_type: '2', role: 'Sales Agent' } as any;
const inAnHour = () => new Date(Date.now() + 3600_000).toISOString();

const conversation = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 4,
  customer_name: 'Rowena Bautista',
  profile_pic: null,
  last_message_text: 'Available pa po ba ang 550W panel?',
  last_message_at: new Date().toISOString(),
  last_customer_message_at: new Date().toISOString(),
  reply_window_ends_at: inAnHour(),
  unread_count: 2,
  ...overrides,
});

const thread = (conv = conversation()) => ({
  conversation: conv,
  messages: [
    { id: 11, direction: 'in' as const, text: 'Available pa po ba ang 550W panel?', attachments: [], sent_at: new Date().toISOString(), sent_by_name: null },
    { id: 12, direction: 'out' as const, text: 'Opo, meron pa.', attachments: [], sent_at: new Date().toISOString(), sent_by_name: null },
  ],
});

describe('MessengerInboxView', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    permissions.canAdd = true;
    window.history.replaceState(null, '');
    mockedList.mockResolvedValue({ connected: true, conversations: [conversation()] as any });
    mockedThread.mockResolvedValue(thread() as any);
    mockedSend.mockResolvedValue(undefined);
    mockedRead.mockResolvedValue(undefined);
  });

  it('lists conversations with the unread count and no internal ids', async () => {
    render(<MessengerInboxView currentUser={staffUser} />);

    const row = await screen.findByRole('button', { name: /Rowena Bautista/ });
    expect(row).toHaveTextContent('Available pa po ba ang 550W panel?');
    expect(row).toHaveTextContent('2');
    expect(screen.queryByText(/psid/i)).not.toBeInTheDocument();
  });

  it('shows the linked customer first and the Facebook name beneath, in the list and the header', async () => {
    const linked = conversation({ linked_customer_name: 'Bautista Diesel Parts' });
    mockedList.mockResolvedValue({ connected: true, conversations: [linked] as any });
    mockedThread.mockResolvedValue(thread(linked) as any);
    render(<MessengerInboxView currentUser={staffUser} />);

    const row = await screen.findByRole('button', { name: /Bautista Diesel Parts/ });
    expect(row).toHaveTextContent('Rowena Bautista on Facebook');
    await userEvent.click(row);
    expect(await screen.findByRole('heading', { name: 'Bautista Diesel Parts' })).toBeInTheDocument();
  });

  it('loads older conversations on request', async () => {
    mockedList.mockResolvedValue({ connected: true, has_more: true, conversations: [conversation()] as any });
    render(<MessengerInboxView currentUser={staffUser} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Show older conversations' }));
    await waitFor(() => expect(mockedList).toHaveBeenLastCalledWith('', 600));
  });

  it('offers the import to the Master User only', async () => {
    const { unmount } = render(<MessengerInboxView currentUser={staffUser} />);
    await screen.findByRole('button', { name: /Rowena Bautista/ });
    expect(screen.queryByRole('button', { name: 'Import past conversations' })).not.toBeInTheDocument();
    unmount();
    render(<MessengerInboxView currentUser={{ ...staffUser, user_type: '1' }} />);
    expect(await screen.findByRole('button', { name: 'Import past conversations' })).toBeInTheDocument();
  });

  it('opens a conversation, marks it read and shows who sent each reply', async () => {
    render(<MessengerInboxView currentUser={staffUser} />);

    await userEvent.click(await screen.findByRole('button', { name: /Rowena Bautista/ }));

    const thread = screen.getByRole('region', { name: 'Conversation' });
    expect(await within(thread).findByText('Opo, meron pa.')).toBeInTheDocument();
    expect(within(thread).getByText(/Sent from Facebook/)).toBeInTheDocument();
    expect(mockedRead).toHaveBeenCalledWith(4);
    expect(window.history.state?.messengerInbox).toEqual({ conversationId: 4 });
  });

  it('sends a trimmed reply with Enter and clears the box', async () => {
    render(<MessengerInboxView currentUser={staffUser} />);
    await userEvent.click(await screen.findByRole('button', { name: /Rowena Bautista/ }));

    const box = await screen.findByLabelText('Reply to Rowena Bautista');
    await userEvent.type(box, '  Good day po!  {Enter}');

    await waitFor(() => expect(mockedSend).toHaveBeenCalledWith(4, 'Good day po!'));
    await waitFor(() => expect(box).toHaveValue(''));
  });

  it('keeps the typed reply and shows the error when sending fails', async () => {
    mockedSend.mockRejectedValueOnce(new Error("Facebook only allows replies within 24 hours of the customer's last message."));
    render(<MessengerInboxView currentUser={staffUser} />);
    await userEvent.click(await screen.findByRole('button', { name: /Rowena Bautista/ }));

    const box = await screen.findByLabelText('Reply to Rowena Bautista');
    await userEvent.type(box, 'Hello{Enter}');

    await waitFor(() => expect(toastMock.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' })));
    expect(box).toHaveValue('Hello');
  });

  it('blocks replies after the 24-hour window', async () => {
    const closed = conversation({ reply_window_ends_at: new Date(Date.now() - 1000).toISOString() });
    mockedList.mockResolvedValue({ connected: true, conversations: [closed] as any });
    mockedThread.mockResolvedValue(thread(closed as any) as any);
    render(<MessengerInboxView currentUser={staffUser} />);
    await userEvent.click(await screen.findByRole('button', { name: /Rowena Bautista/ }));

    expect(await screen.findByText(/only allows replies within 24 hours/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Reply to Rowena Bautista')).not.toBeInTheDocument();
  });

  it('lets staff without reply permission read but not reply', async () => {
    permissions.canAdd = false;
    render(<MessengerInboxView currentUser={staffUser} />);
    await userEvent.click(await screen.findByRole('button', { name: /Rowena Bautista/ }));

    expect(await screen.findByText(/do not have permission to reply/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send/ })).not.toBeInTheDocument();
  });

  it('blocks replies over 2000 characters', async () => {
    render(<MessengerInboxView currentUser={staffUser} />);
    await userEvent.click(await screen.findByRole('button', { name: /Rowena Bautista/ }));
    const box = await screen.findByLabelText('Reply to Rowena Bautista');
    await userEvent.click(box);
    await userEvent.paste('a'.repeat(2001));

    expect(screen.getByText(/up to 2000 characters/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send/ })).toBeDisabled();
  });

  it('keeps the search results when an older list reply arrives late', async () => {
    let resolveOld: (value: any) => void = () => undefined;
    mockedList.mockImplementation((query = '') =>
      query === 'juan'
        ? Promise.resolve({ connected: true, conversations: [conversation({ id: 9, customer_name: 'Juan Dela Cruz' })] as any })
        : new Promise((resolve) => { resolveOld = resolve; }));
    render(<MessengerInboxView currentUser={staffUser} />);
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith('', 300));

    await userEvent.type(screen.getByLabelText('Search conversations'), 'juan');
    expect(await screen.findByRole('button', { name: /Juan Dela Cruz/ })).toBeInTheDocument();
    resolveOld({ connected: true, conversations: [conversation()] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByRole('button', { name: /Juan Dela Cruz/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rowena Bautista/ })).not.toBeInTheDocument();
  });

  it('shows the not-connected notice and the empty state', async () => {
    mockedList.mockResolvedValue({ connected: false, conversations: [] });
    render(<MessengerInboxView currentUser={staffUser} />);

    expect(await screen.findByText(/Facebook is not connected yet/)).toBeInTheDocument();
    expect(screen.getByText(/No Messenger conversations yet/)).toBeInTheDocument();
  });
});
