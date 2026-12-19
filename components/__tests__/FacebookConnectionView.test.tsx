import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import FacebookConnectionView from '../FacebookConnectionView';
import { fetchFacebookConnection, saveFacebookConnection } from '../../services/facebookConnectionService';

vi.mock('../../services/facebookConnectionService', () => ({
  fetchFacebookConnection: vi.fn(),
  saveFacebookConnection: vi.fn(),
  messengerWebhookCallbackUrl: (origin: string) => `${origin}/api/v1/webhooks/messenger`,
}));

const toastMock = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('../ToastProvider', () => ({
  useToast: () => toastMock,
}));

const mockedFetch = vi.mocked(fetchFacebookConnection);
const mockedSave = vi.mocked(saveFacebookConnection);

const masterUser = { id: '1', user_type: '1', role: 'Master User' } as any;
const staffUser = { id: '2', user_type: '2', role: 'Sales Agent' } as any;

const savedView = {
  app_id: '1234567890123',
  page_id: '109876543210987',
  app_secret: { saved: true, last4: 'a1b2' },
  page_access_token: { saved: true, last4: '9fXk' },
  verify_token: { saved: false, last4: null },
  updated_at: '2026-12-19T07:40:00+00:00',
};

describe('FacebookConnectionView', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockedFetch.mockResolvedValue(savedView);
    mockedSave.mockImplementation(async () => ({
      ...savedView,
      verify_token: { saved: true, last4: '77qp' },
    }));
  });

  it('shows the saved IDs and masked secret status to the Master User', async () => {
    render(<FacebookConnectionView currentUser={masterUser} />);

    expect(await screen.findByRole('heading', { name: 'Facebook Connection' })).toBeInTheDocument();
    expect(await screen.findByDisplayValue('1234567890123')).toBeInTheDocument();
    expect(screen.getByDisplayValue('109876543210987')).toBeInTheDocument();
    expect(screen.getByText('Saved · ends in a1b2')).toBeInTheDocument();
    expect(screen.getByText('Saved · ends in 9fXk')).toBeInTheDocument();
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
    expect((screen.getByLabelText('App Secret') as HTMLInputElement).value).toBe('');
  });

  it('shows the Messenger Callback URL with a copy button and an https warning on http', async () => {
    render(<FacebookConnectionView currentUser={masterUser} />);

    const url = (await screen.findByLabelText('Callback URL')) as HTMLInputElement;
    expect(url.value).toBe(`${window.location.origin}/api/v1/webhooks/messenger`);
    expect(screen.getByRole('button', { name: /Copy/ })).toBeInTheDocument();
    expect(screen.getByText(/only accepts a public address that starts with https/)).toBeInTheDocument();
  });

  it('blocks staff users without loading the settings', async () => {
    render(<FacebookConnectionView currentUser={staffUser} />);

    expect(screen.getByRole('heading', { name: 'Master User access required' })).toBeInTheDocument();
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it('saves the IDs plus only the secrets that were typed, then clears the secret fields', async () => {
    const user = userEvent.setup();
    render(<FacebookConnectionView currentUser={masterUser} />);
    await screen.findByDisplayValue('1234567890123');

    await user.type(screen.getByLabelText('Webhook Verify Token'), 'james-verify-77qp');
    await user.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(mockedSave).toHaveBeenCalledTimes(1));
    expect(mockedSave).toHaveBeenCalledWith({
      app_id: '1234567890123',
      page_id: '109876543210987',
      verify_token: 'james-verify-77qp',
    });
    expect(await screen.findByText('Saved · ends in 77qp')).toBeInTheDocument();
    expect((screen.getByLabelText('Webhook Verify Token') as HTMLInputElement).value).toBe('');
    expect(toastMock.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
  });

  it('rejects a Page ID with letters before saving', async () => {
    const user = userEvent.setup();
    render(<FacebookConnectionView currentUser={masterUser} />);
    const pageId = await screen.findByDisplayValue('109876543210987');

    await user.clear(pageId);
    await user.type(pageId, 'my-page');
    await user.click(screen.getByRole('button', { name: /save/i }));

    expect(await screen.findByText('Facebook Page ID must contain digits only.')).toBeInTheDocument();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it('rejects a token that contains spaces before saving', async () => {
    const user = userEvent.setup();
    render(<FacebookConnectionView currentUser={masterUser} />);
    await screen.findByDisplayValue('1234567890123');

    await user.type(screen.getByLabelText('Page Access Token'), 'EAA abc');
    await user.click(screen.getByRole('button', { name: /save/i }));

    expect(await screen.findByText(/Page Access Token must not contain spaces/)).toBeInTheDocument();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it('keeps typed values when saving fails', async () => {
    const user = userEvent.setup();
    mockedSave.mockRejectedValueOnce(new Error('Server unavailable'));
    render(<FacebookConnectionView currentUser={masterUser} />);
    await screen.findByDisplayValue('1234567890123');

    await user.type(screen.getByLabelText('App Secret'), 'abcdef0123456789');
    await user.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(toastMock.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' })));
    expect((screen.getByLabelText('App Secret') as HTMLInputElement).value).toBe('abcdef0123456789');
  });
});
