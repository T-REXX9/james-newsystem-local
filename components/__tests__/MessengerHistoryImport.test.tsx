import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MessengerHistoryImport from '../MessengerHistoryImport';
import { MessengerImport, fetchMessengerImport, runMessengerImportStep } from '../../services/messengerInboxService';

vi.mock('../../services/messengerInboxService', () => ({ fetchMessengerImport: vi.fn(), runMessengerImportStep: vi.fn() }));

const state = (overrides: Partial<MessengerImport>): MessengerImport => ({
  status: 'running', conversations_checked: 10, people_added: 1, messages_added: 20, conversations_skipped: 0, error: null, started_at: '2026-12-22T00:00:00Z', ...overrides,
});

describe('MessengerHistoryImport', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.mocked(fetchMessengerImport).mockResolvedValue(null);
  });

  it('runs batch after batch until the import is done', async () => {
    vi.mocked(runMessengerImportStep).mockResolvedValueOnce(state({})).mockResolvedValueOnce(state({ status: 'done', conversations_checked: 13 }));
    render(<MessengerHistoryImport disabled={false} onProgress={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import past conversations' }));

    expect(await screen.findByText(/Importing. Keep this page open. 10 conversations checked, 1 person and 20 messages added./)).toBeInTheDocument();
    expect(await screen.findByText(/Import finished. 13 conversations/, undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(runMessengerImportStep).toHaveBeenCalledTimes(2);
  });

  it('shows why it stopped and offers to continue', async () => {
    vi.mocked(runMessengerImportStep).mockResolvedValue(state({ status: 'stopped', error: 'Facebook asked us to slow down.' }));
    render(<MessengerHistoryImport disabled={false} onProgress={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import past conversations' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('slow down');
    expect(screen.getByRole('button', { name: 'Continue import' })).toBeEnabled();
  });

  it('stops between batches and offers to continue an unfinished import after a reload', async () => {
    vi.mocked(runMessengerImportStep).mockResolvedValue(state({}));
    const { unmount } = render(<MessengerHistoryImport disabled={false} onProgress={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import past conversations' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Stop import' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue import' })).toBeInTheDocument(), { timeout: 3000 });
    expect(runMessengerImportStep).toHaveBeenCalledTimes(1);
    unmount();

    vi.mocked(fetchMessengerImport).mockResolvedValue(state({}));
    render(<MessengerHistoryImport disabled={false} onProgress={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Continue import' })).toBeInTheDocument();
  });
});
