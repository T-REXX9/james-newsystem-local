import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DailyCallQaLauncher from '../DailyCallQaLauncher';

const mocks = vi.hoisted(() => ({ fetchPlaybook: vi.fn() }));

vi.mock('../../services/dailyCallQaService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/dailyCallQaService')>();
  return { ...actual, fetchDailyCallQaPlaybook: mocks.fetchPlaybook };
});

const subject = (id: number, folderId: number, question: string, answer: string) => ({
  id, folderId, question, answer, attachments: [], version: 1, updatedAt: '', updatedByName: '', readAt: '',
});

const playbook = [
  { id: 10, name: 'Pricing', subjects: [subject(1, 10, 'Price is too high', 'Our price includes free delivery.'), subject(2, 10, 'Can I have a discount?', 'Discounts start at 10 pieces.')] },
  { id: 20, name: 'Defective items', subjects: [subject(3, 20, 'Item is defective', 'We replace it within 7 days.')] },
];

describe('DailyCallQaLauncher', () => {
  afterEach(() => {
    cleanup();
    mocks.fetchPlaybook.mockReset();
    window.history.replaceState(null, '', window.location.href);
  });

  it('opens every Q&A answer from the top bar and filters by question or answer text', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook);
    render(<DailyCallQaLauncher />);

    fireEvent.click(screen.getByRole('button', { name: 'Customer Q&A' }));
    const dialog = await screen.findByRole('dialog', { name: 'Customer Q&A' });
    expect(await within(dialog).findByText('Our price includes free delivery.')).toBeInTheDocument();
    expect(within(dialog).getByText('We replace it within 7 days.')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search customer Q&A' }), { target: { value: 'pieces' } });
    expect(within(dialog).getByText('Can I have a discount?')).toBeInTheDocument();
    expect(within(dialog).queryByText('Price is too high')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Item is defective')).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search customer Q&A' }), { target: { value: 'zzz' } });
    expect(within(dialog).getByText(/No question matches/)).toBeInTheDocument();
  });

  it('closes with browser Back and with the close button', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook);
    render(<DailyCallQaLauncher />);

    fireEvent.click(screen.getByRole('button', { name: 'Customer Q&A' }));
    await screen.findByRole('dialog');
    window.history.back();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Customer Q&A' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Close customer Q&A' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(window.history.state?.__jamesQaModal).toBeUndefined();
  });

  it('shows an empty message when the owner has not added Q&A', async () => {
    mocks.fetchPlaybook.mockResolvedValue([]);
    render(<DailyCallQaLauncher />);

    fireEvent.click(screen.getByRole('button', { name: 'Customer Q&A' }));
    expect(await screen.findByText('The owner has not added any customer questions yet.')).toBeInTheDocument();
  });
});
