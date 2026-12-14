import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IncidentExplanationLog from '../IncidentExplanationLog';
import IncidentReportSubjectField from '../IncidentReportSubjectField';
import { buildIncidentPrintData } from '../IncidentReportParts';

const addExplanationMock = vi.fn();
const setSubjectMock = vi.fn();

vi.mock('../../services/dailyCallCustomerDetailService', () => ({
  addDailyCallIncidentReportExplanation: (...args: unknown[]) => addExplanationMock(...args),
  setDailyCallIncidentReportSubject: (...args: unknown[]) => setSubjectMock(...args),
}));

vi.mock('../IncidentAttachmentList', () => ({
  default: ({ attachments }: { attachments: string[] }) => <div data-testid="attachments">{attachments.join(',')}</div>,
}));

const laterEntry = {
  id: 7,
  explanation: 'Customer sent a second photo of the crack.',
  attachments: ['/api/v1/daily-call-monitoring/customers/c-1/incident-attachments/c-1_2.jpg'],
  created_by_name: 'Agent Two',
  created_at: '2026-12-13 10:05:00',
};

const renderLog = (overrides: Partial<React.ComponentProps<typeof IncidentExplanationLog>> = {}) => {
  const onExplanationsChange = vi.fn();
  render(
    <IncidentExplanationLog
      reportId="ir-1"
      reportLabel="IR-2601"
      contactId="c-1"
      description="Nozzle leaks on first use."
      reportDate="2026-12-12"
      reportTime="09:30:00"
      reportedBy="Agent One"
      explanations={[laterEntry]}
      canAdd
      onExplanationsChange={onExplanationsChange}
      {...overrides}
    />
  );
  return { onExplanationsChange };
};

describe('IncidentExplanationLog', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists the first report and later explanations with date, time and agent', () => {
    renderLog();

    const entries = screen.getAllByRole('listitem');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('Nozzle leaks on first use.');
    expect(entries[0]).toHaveTextContent('09:30');
    expect(entries[0]).toHaveTextContent('by Agent One');
    expect(entries[0]).toHaveTextContent(/first report/i);
    expect(entries[1]).toHaveTextContent('Customer sent a second photo of the crack.');
    expect(entries[1]).toHaveTextContent('10:05');
    expect(entries[1]).toHaveTextContent('by Agent Two');
    expect(screen.getByTestId('attachments')).toHaveTextContent('c-1_2.jpg');
  });

  it('adds a new explanation to the same incident report', async () => {
    const user = userEvent.setup();
    const saved = { ...laterEntry, id: 8, explanation: 'Supplier confirmed the batch is defective.', attachments: [] };
    addExplanationMock.mockResolvedValue({ id: 'ir-1', explanations: [laterEntry, saved] });
    const { onExplanationsChange } = renderLog();

    await user.click(screen.getByRole('button', { name: 'Add Explanation' }));
    await user.type(screen.getByLabelText(/New explanation/), 'Supplier confirmed the batch is defective.');
    await user.click(screen.getByRole('button', { name: 'Save Explanation' }));

    await waitFor(() => expect(addExplanationMock).toHaveBeenCalledWith('ir-1', {
      explanation: 'Supplier confirmed the batch is defective.',
      attachments: [],
    }));
    expect(onExplanationsChange).toHaveBeenCalledWith([laterEntry, saved]);
    expect(screen.queryByLabelText(/New explanation/)).not.toBeInTheDocument();
  });

  it('does not save a blank explanation', async () => {
    const user = userEvent.setup();
    renderLog();

    await user.click(screen.getByRole('button', { name: 'Add Explanation' }));
    await user.click(screen.getByRole('button', { name: 'Save Explanation' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Explain the new information before saving.');
    expect(addExplanationMock).not.toHaveBeenCalled();
  });

  it('hides Add Explanation without the add right', () => {
    renderLog({ canAdd: false });
    expect(screen.queryByRole('button', { name: 'Add Explanation' })).not.toBeInTheDocument();
  });
});

describe('IncidentReportSubjectField', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('changes the subject while the report is pending', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    setSubjectMock.mockResolvedValue({ id: 'ir-1', subject: 'factory_defect' });
    render(
      <IncidentReportSubjectField reportId="ir-1" reportLabel="IR-2601" subject="others" approvalStatus="pending" canEdit onSaved={onSaved} />
    );

    await user.selectOptions(screen.getByLabelText('Subject for IR-2601'), 'factory_defect');

    await waitFor(() => expect(setSubjectMock).toHaveBeenCalledWith('ir-1', 'factory_defect'));
    expect(onSaved).toHaveBeenCalledWith('factory_defect');
  });

  it('is read-only once reviewed', () => {
    render(
      <IncidentReportSubjectField reportId="ir-1" reportLabel="IR-2601" subject="factory_defect" approvalStatus="approved" canEdit onSaved={vi.fn()} />
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByText('Factory defect')).toBeInTheDocument();
  });

  it('lets an older reviewed report without a subject get one', () => {
    render(
      <IncidentReportSubjectField reportId="ir-1" reportLabel="IR-2601" subject={null} approvalStatus="approved" canEdit onSaved={vi.fn()} />
    );
    expect(screen.getByLabelText('Subject for IR-2601')).toHaveValue('');
  });
});

describe('incident print data', () => {
  it('carries the subject and every explanation', () => {
    const data = buildIncidentPrintData({
      approval_status: 'pending',
      issue_type: 'product_quality',
      subject: 'not_same_as_sample',
      description: 'First explanation.',
      explanations: [laterEntry],
    }, 'IR-2601', 'Alpha Co');

    expect(data.subject).toBe('Item not the same as their sample');
    expect(data.explanations).toEqual([
      expect.objectContaining({ by: 'Agent Two', text: laterEntry.explanation, attachmentCount: 1 }),
    ]);
    expect(data.explanations?.[0].when).toContain('10:05');
  });
});
