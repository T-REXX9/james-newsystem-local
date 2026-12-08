import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DailyCallListNotePanel from '../DailyCallListNotePanel';
import type { DailyCallListNote } from '../../services/dailyCallListNoteService';

const note: DailyCallListNote = {
  listKey: 'unverified',
  note: 'Look for diesel calibration prospects in Mindanao only.',
  updatedAt: '2026-12-08 14:30:00',
  updatedByName: 'Owner Name',
};

describe('DailyCallListNotePanel', () => {
  it('shows the note with its date and author to staff, without an edit control', () => {
    render(<DailyCallListNotePanel listKey="unverified" listLabel="Unverified Prospects" note={note} canEdit={false} toneClassName="" onSave={vi.fn()} />);

    expect(screen.getByText(note.note)).toBeInTheDocument();
    expect(screen.getByText(/Updated .*2026.* by Owner Name/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /note for/i })).not.toBeInTheDocument();
  });

  it('renders nothing for staff when the list has no note', () => {
    const { container } = render(<DailyCallListNotePanel listKey="priority" listLabel="Priority List" canEdit={false} toneClassName="" onSave={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lets the owner add a note for the list', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<DailyCallListNotePanel listKey="priority" listLabel="Priority List" canEdit toneClassName="" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add note for Priority List' }));
    fireEvent.change(screen.getByLabelText(/Note for staff/), { target: { value: '  Call all Cebu shops first.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('priority', 'Call all Cebu shops first.'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save note' })).not.toBeInTheDocument());
  });

  it('keeps the editor open and shows the error when saving fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Only the Master User can perform this action'));
    render(<DailyCallListNotePanel listKey="recovery" listLabel="Recovery List" note={{ ...note, listKey: 'recovery' }} canEdit toneClassName="" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit note for Recovery List' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Only the Master User can perform this action');
    expect(screen.getByRole('button', { name: 'Save note' })).toBeInTheDocument();
  });
});
