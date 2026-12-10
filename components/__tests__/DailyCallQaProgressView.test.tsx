import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DailyCallQaProgressView from '../DailyCallQaProgressView';

const mocks = vi.hoisted(() => ({ fetchPlaybook: vi.fn(), fetchProgress: vi.fn() }));

vi.mock('../../services/dailyCallQaService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/dailyCallQaService')>();
  return { ...actual, fetchDailyCallQaPlaybook: mocks.fetchPlaybook, fetchDailyCallQaProgress: mocks.fetchProgress };
});

const subject = (id: number, folderId: number, question: string) => ({
  id, folderId, question, answer: 'Answer', attachments: [], version: 1, updatedAt: '', updatedByName: '', readAt: '',
});

describe('DailyCallQaProgressView', () => {
  afterEach(() => {
    cleanup();
    mocks.fetchPlaybook.mockReset();
    mocks.fetchProgress.mockReset();
  });

  it('shows each staff member’s read count per folder and what they have not read', async () => {
    mocks.fetchPlaybook.mockResolvedValue([
      { id: 10, name: 'Pricing', subjects: [subject(1, 10, 'Price is too high'), subject(2, 10, 'Can I have a discount?')] },
      { id: 20, name: 'Defective items', subjects: [subject(3, 20, 'Item is defective')] },
    ]);
    mocks.fetchProgress.mockResolvedValue([
      { userId: 64, name: 'Irene Salvador', reads: { 1: '2026-12-09 10:00:00', 2: '2026-12-09 10:05:00', 3: '2026-12-09 10:10:00' } },
      { userId: 92, name: 'Khai', reads: { 1: '2026-12-09 10:00:00' } },
    ]);
    render(<DailyCallQaProgressView />);

    const irene = (await screen.findByRole('rowheader', { name: 'Irene Salvador' })).closest('tr')!;
    expect(within(irene).getByText('3/3')).toBeInTheDocument();
    const khai = screen.getByRole('rowheader', { name: 'Khai' }).closest('tr')!;
    expect(within(khai).getByText('1/3')).toBeInTheDocument();
    expect(within(khai).getByText('1/2')).toBeInTheDocument();
    expect(within(khai).getByText('0/1')).toBeInTheDocument();

    fireEvent.click(within(khai).getByRole('button', { name: 'Details' }));
    expect(screen.getAllByText('Not read')).toHaveLength(2);
  });

  it('asks the owner to add questions before tracking progress', async () => {
    mocks.fetchPlaybook.mockResolvedValue([]);
    mocks.fetchProgress.mockResolvedValue([{ userId: 64, name: 'Irene Salvador', reads: {} }]);
    render(<DailyCallQaProgressView />);

    expect(await screen.findByText(/Add questions in Q&A Training/)).toBeInTheDocument();
  });
});
