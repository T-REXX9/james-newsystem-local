import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import CreateIncidentReportModal from '../CreateIncidentReportModal';
import { createDailyCallIncidentReport } from '../../services/dailyCallCustomerDetailService';

const uploadIncidentAttachmentMock = vi.fn();
const addToastMock = vi.fn();

vi.mock('../../services/dailyCallCustomerDetailService', () => ({
  createDailyCallIncidentReport: vi.fn(),
}));

// The order + parts picker is covered by its own tests; here a stub picks DR D24116 with one part.
vi.mock('../IncidentOrderPartsPicker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../IncidentOrderPartsPicker')>();
  return {
    ...actual,
    default: ({ onChange, error }: { onChange: (next: any) => void; error?: string }) => (
      <div>
        <button
          type="button"
          onClick={() => onChange({
            order: { type: 'order_slip', refno: 'dr-1', doc_no: 'D24116', date: '2026-08-30' },
            lines: [{ source_item_id: '1', linv_refno: 'inv-1', item_code: 'IC-1', part_no: 'PN-100', brand: '', description: 'Injector', unit_price: 100, unit: 'PC', qty: 4 }],
            picked: { 'inv-1|IC-1': '2' },
          })}
        >
          Pick order D24116
        </button>
        {error && <p>{error}</p>}
      </div>
    ),
  };
});

vi.mock('../../services/incidentAttachmentService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/incidentAttachmentService')>()),
  uploadIncidentAttachment: (...args: unknown[]) => uploadIncidentAttachmentMock(...args),
}));

vi.mock('../ToastProvider', () => ({
  useToast: () => ({ addToast: addToastMock }),
}));


const localDateValue = (date: Date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-');

describe('CreateIncidentReportModal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('renders above the page layout without clipping its header', () => {
    const { getByTestId } = render(
      <div data-testid="page-layout">
        <CreateIncidentReportModal
          contactId="contact-1"
          isOpen
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          currentUser={null}
        />
      </div>
    );

    const dialog = screen.getByRole('dialog', { name: 'Create Incident Report' });
    expect(within(getByTestId('page-layout')).queryByRole('dialog')).not.toBeInTheDocument();
    expect(dialog.parentElement?.parentElement).toHaveClass('z-[11000]');
    expect(dialog).toHaveClass('flex-col', 'overflow-hidden', 'max-h-[calc(100dvh-2rem)]');
    expect(screen.getByText('Create Incident Report').parentElement).toHaveClass('shrink-0');
  });

  it('defaults the incident date to the current local date every time it opens', async () => {
    const firstDate = new Date(2026, 7, 27, 10, 30);
    vi.setSystemTime(firstDate);

    const props = {
      contactId: 'contact-1',
      onClose: vi.fn(),
      onSuccess: vi.fn(),
      currentUser: null,
    };
    const { rerender } = render(<CreateIncidentReportModal {...props} isOpen />);

    const incidentDate = screen.getByLabelText(/Incident Date/) as HTMLInputElement;
    expect(incidentDate.value).toBe(localDateValue(firstDate));

    rerender(<CreateIncidentReportModal {...props} isOpen={false} />);
    const nextDate = new Date(2026, 7, 28, 8, 15);
    vi.setSystemTime(nextDate);
    rerender(<CreateIncidentReportModal {...props} isOpen />);

    expect((screen.getByLabelText(/Incident Date/) as HTMLInputElement).value).toBe(localDateValue(nextDate));
  });

  it('accepts today as the incident date and still rejects tomorrow', async () => {
    const today = new Date(2026, 8, 2, 3, 20);
    vi.setSystemTime(today);

    render(
      <CreateIncidentReportModal
        contactId="contact-1"
        isOpen
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentUser={{ full_name: 'Master User' } as any}
      />
    );

    const incidentDate = screen.getByLabelText(/Incident Date/) as HTMLInputElement;

    fireEvent.blur(incidentDate);
    expect(screen.queryByText('Please choose an incident date that is not in the future.')).not.toBeInTheDocument();

    fireEvent.change(incidentDate, { target: { value: '2026-09-03' } });
    fireEvent.blur(incidentDate);

    expect(screen.getAllByText('Please choose an incident date that is not in the future.').length).toBeGreaterThan(0);
  });

  it('includes the Incident Report Number in the success toast', async () => {
    vi.useRealTimers();
    vi.mocked(createDailyCallIncidentReport).mockResolvedValue({
      id: 'incident-uuid-1',
      ir_number: 'IR-2601',
      contact_id: 'contact-1',
      report_date: '2026-09-02',
      report_time: '09:30:00',
      incident_date: '2026-09-02',
      incident_time: '09:30:00',
      issue_type: 'other',
      description: 'Package arrived with missing items.',
      reported_by: 'Master User',
      done_by: 'Master User',
      approval_status: 'pending',
    } as any);

    render(
      <CreateIncidentReportModal
        contactId="contact-1"
        isOpen
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentUser={{ full_name: 'Master User' } as any}
      />
    );

    fireEvent.change(screen.getByLabelText(/Issue Type/), { target: { value: 'other' } });
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: 'factory_defect' } });
    fireEvent.change(screen.getByLabelText(/Explain the Incident/), {
      target: { value: 'Package arrived with missing items.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pick order D24116' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Report' }));

    await waitFor(() => {
      expect(addToastMock).toHaveBeenCalledWith(expect.objectContaining({
        type: 'success',
        description: expect.stringContaining('IR-2601'),
      }));
    });
    expect(createDailyCallIncidentReport).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'factory_defect',
      order: { type: 'order_slip', refno: 'dr-1' },
      items: [{ linv_refno: 'inv-1', item_code: 'IC-1', quantity: 2 }],
    }));
  });

  it('requires the order ref # before saving', async () => {
    vi.useRealTimers();
    render(
      <CreateIncidentReportModal
        contactId="contact-1"
        isOpen
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentUser={{ full_name: 'Master User' } as any}
      />
    );

    fireEvent.change(screen.getByLabelText(/Issue Type/), { target: { value: 'other' } });
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: 'factory_defect' } });
    fireEvent.change(screen.getByLabelText(/Explain the Incident/), {
      target: { value: 'Package arrived with missing items.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Report' }));

    expect((await screen.findAllByText('Select the order ref # (DR / Invoice) for this incident report.')).length).toBeGreaterThan(0);
    expect(createDailyCallIncidentReport).not.toHaveBeenCalled();
  });

  it('requires the subject before saving', async () => {
    vi.useRealTimers();
    render(
      <CreateIncidentReportModal
        contactId="contact-1"
        isOpen
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentUser={{ full_name: 'Master User' } as any}
      />
    );

    expect(screen.getByRole('option', { name: 'Item not the same as their sample' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Issue Type/), { target: { value: 'other' } });
    fireEvent.change(screen.getByLabelText(/Explain the Incident/), {
      target: { value: 'Package arrived with missing items.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pick order D24116' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Report' }));

    expect((await screen.findAllByText(/enter the subject/i)).length).toBeGreaterThan(0);
    expect(createDailyCallIncidentReport).not.toHaveBeenCalled();
  });

  describe('picture/video evidence (case 188)', () => {
    const mockSavedReport = () => {
      vi.mocked(createDailyCallIncidentReport).mockResolvedValue({ id: 'incident-uuid-2', ir_number: 'IR-2602' } as any);
    };
    const renderModal = () => render(
      <CreateIncidentReportModal
        contactId="contact-1"
        isOpen
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentUser={{ full_name: 'Master User' } as any}
      />
    );
    const fillRequired = () => {
      fireEvent.change(screen.getByLabelText(/Issue Type/), { target: { value: 'other' } });
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: 'factory_defect' } });
      fireEvent.change(screen.getByLabelText(/Explain the Incident/), {
        target: { value: 'Customer sent a photo of the cracked part.' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Pick order D24116' }));
    };

    beforeEach(() => {
      vi.useRealTimers();
      URL.createObjectURL = vi.fn(() => 'blob:preview');
      URL.revokeObjectURL = vi.fn();
    });

    it('uploads dropped pictures and saves their URLs on the report', async () => {
      mockSavedReport();
      uploadIncidentAttachmentMock.mockResolvedValue({ url: '/api/v1/daily-call-monitoring/customers/contact-1/incident-attachments/contact-1_1_ab.jpg', mime: 'image/jpeg' });
      renderModal();
      fillRequired();

      const photo = new File(['jpeg-bytes'], 'cracked.jpg', { type: 'image/jpeg' });
      fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [photo], types: ['Files'] } });

      expect(await screen.findByText('cracked.jpg')).toBeInTheDocument();
      await waitFor(() => expect(uploadIncidentAttachmentMock).toHaveBeenCalledWith('contact-1', photo, expect.any(Object)));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Create Report' })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: 'Create Report' }));

      await waitFor(() => expect(createDailyCallIncidentReport).toHaveBeenCalledWith(expect.objectContaining({
        attachments: ['/api/v1/daily-call-monitoring/customers/contact-1/incident-attachments/contact-1_1_ab.jpg'],
      })));
    });

    it('accepts a pasted screenshot', async () => {
      uploadIncidentAttachmentMock.mockResolvedValue({ url: '/x/incident-attachments/a.png', mime: 'image/png' });
      renderModal();

      const screenshot = new File(['png'], 'image.png', { type: 'image/png' });
      const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(pasteEvent, 'clipboardData', { value: { files: [screenshot] } });
      document.dispatchEvent(pasteEvent);

      await waitFor(() => expect(uploadIncidentAttachmentMock).toHaveBeenCalledTimes(1));
      expect(pasteEvent.defaultPrevented).toBe(true);
      expect(await screen.findByText(/^pasted-.*\.png$/)).toBeInTheDocument();
    });

    it('rejects files that are not pictures or videos', async () => {
      renderModal();
      const input = document.getElementById('incident-attachment-input') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' })] } });

      expect(await screen.findByRole('alert')).toHaveTextContent('invoice.pdf is not a picture or video.');
      expect(uploadIncidentAttachmentMock).not.toHaveBeenCalled();
    });

    it('blocks saving while a file is still uploading', async () => {
      uploadIncidentAttachmentMock.mockReturnValue(new Promise(() => undefined));
      renderModal();
      fillRequired();
      const input = document.getElementById('incident-attachment-input') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [new File(['mp4'], 'clip.mp4', { type: 'video/mp4' })] } });

      expect(await screen.findByRole('button', { name: 'Uploading files...' })).toBeDisabled();
      expect(createDailyCallIncidentReport).not.toHaveBeenCalled();
    });
  });
});
