import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DailyCallQaTrainingView from '../DailyCallQaTrainingView';
import type { DailyCallQaFolder, DailyCallQaSubject } from '../../services/dailyCallQaService';

const mocks = vi.hoisted(() => ({
  fetchPlaybook: vi.fn(),
  markRead: vi.fn(),
  createFolder: vi.fn(),
  createSubject: vi.fn(),
  updateSubject: vi.fn(),
  deleteSubject: vi.fn(),
  moveSubject: vi.fn(),
}));

vi.mock('../../services/dailyCallQaService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/dailyCallQaService')>();
  return {
    ...actual,
    fetchDailyCallQaPlaybook: mocks.fetchPlaybook,
    markDailyCallQaSubjectRead: mocks.markRead,
    createDailyCallQaFolder: mocks.createFolder,
    createDailyCallQaSubject: mocks.createSubject,
    updateDailyCallQaSubject: mocks.updateSubject,
    deleteDailyCallQaSubject: mocks.deleteSubject,
    moveDailyCallQaSubject: mocks.moveSubject,
  };
});

const subject = (overrides: Partial<DailyCallQaSubject>): DailyCallQaSubject => ({
  id: 1,
  folderId: 10,
  question: 'Price is too high',
  answer: 'Our price includes free delivery and warranty.',
  version: 1,
  updatedAt: '2026-12-09 09:00:00',
  updatedByName: 'Owner Name',
  readAt: '',
  ...overrides,
});

const playbook = (): DailyCallQaFolder[] => [
  {
    id: 10,
    name: 'Pricing',
    subjects: [
      subject({ id: 1 }),
      subject({ id: 2, question: 'Can I have a discount?', answer: 'Discounts start at 10 pieces.', readAt: '2026-12-08 10:00:00' }),
    ],
  },
  { id: 20, name: 'Defective items', subjects: [subject({ id: 3, folderId: 20, question: 'Item is defective', answer: 'We replace it within 7 days.', version: 2 })] },
];

describe('DailyCallQaTrainingView', () => {
  afterEach(() => {
    cleanup();
    Object.values(mocks).forEach((mock) => mock.mockReset());
  });

  it('shows staff their reading progress and lets them mark an answer as read', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook());
    mocks.markRead.mockResolvedValue(subject({ id: 1, readAt: '2026-12-09 11:00:00' }));
    render(<DailyCallQaTrainingView canEdit={false} />);

    expect(await screen.findByText('You have read 1 of 3 answers')).toBeInTheDocument();
    const first = screen.getByTestId('qa-subject-1');
    expect(within(first).getByText('Our price includes free delivery and warranty.')).toBeInTheDocument();
    expect(within(screen.getByTestId('qa-subject-2')).getByText(/^Read /)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New folder' })).not.toBeInTheDocument();

    fireEvent.click(within(first).getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(mocks.markRead).toHaveBeenCalledWith(1));
    expect(await screen.findByText('You have read 2 of 3 answers')).toBeInTheDocument();
    expect(within(screen.getByTestId('qa-subject-1')).getByText(/^Read /)).toBeInTheDocument();
  });

  it('flags an answer the owner changed after it was read', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook());
    render(<DailyCallQaTrainingView canEdit={false} />);

    fireEvent.click(await screen.findByRole('button', { name: /Defective items/ }));
    const defective = screen.getByTestId('qa-subject-3');
    expect(within(defective).getByText('Updated')).toBeInTheDocument();
    expect(within(defective).getByRole('button', { name: 'Mark as read' })).toBeInTheDocument();
  });

  it('lets the owner add a question to the selected folder', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook());
    mocks.createSubject.mockResolvedValue(subject({ id: 4, question: 'Do you deliver?', answer: 'Yes, nationwide.' }));
    render(<DailyCallQaTrainingView canEdit />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add question' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Customer question' }), { target: { value: '  Do you deliver?  ' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Answer for staff' }), { target: { value: 'Yes, nationwide.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add question' }));

    await waitFor(() => expect(mocks.createSubject).toHaveBeenCalledWith(10, 'Do you deliver?', 'Yes, nationwide.'));
    expect(await screen.findByTestId('qa-subject-4')).toHaveTextContent('Yes, nationwide.');
    expect(screen.queryByRole('button', { name: 'Mark as read' })).not.toBeInTheDocument();
  });

  it('keeps the editor open with the server error when saving fails', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook());
    mocks.updateSubject.mockRejectedValue(new Error('Answer must be 4000 characters or fewer'));
    render(<DailyCallQaTrainingView canEdit />);

    const first = await screen.findByTestId('qa-subject-1');
    fireEvent.click(within(first).getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Answer must be 4000 characters or fewer');
    expect(screen.getByRole('textbox', { name: 'Answer for staff' })).toBeInTheDocument();
  });

  it('asks before deleting a question', async () => {
    mocks.fetchPlaybook.mockResolvedValue(playbook());
    mocks.deleteSubject.mockResolvedValue({ id: 1 });
    render(<DailyCallQaTrainingView canEdit />);

    fireEvent.click(await screen.findByRole('button', { name: 'Delete "Price is too high"' }));
    expect(mocks.deleteSubject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.deleteSubject).toHaveBeenCalledWith(1));
  });

  it('shows the empty state and a retry on load errors', async () => {
    mocks.fetchPlaybook.mockRejectedValueOnce(new Error('Network down')).mockResolvedValueOnce([]);
    render(<DailyCallQaTrainingView canEdit />);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No Q&A yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New folder' })).toBeInTheDocument();
  });
});
