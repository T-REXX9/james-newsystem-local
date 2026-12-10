import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import IncidentAttachmentList from '../IncidentAttachmentList';

const resolveMock = vi.fn();

vi.mock('../../services/incidentAttachmentService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/incidentAttachmentService')>()),
  resolveIncidentAttachmentDisplayUrl: (...args: unknown[]) => resolveMock(...args),
}));

describe('IncidentAttachmentList (case 188)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows saved pictures inline, loads videos only when opened, and keeps legacy links', async () => {
    URL.revokeObjectURL = vi.fn();
    resolveMock.mockImplementation(async (url: string) => `blob:${url.split('/').pop()}`);
    const photo = '/api/v1/daily-call-monitoring/customers/c1/incident-attachments/c1_1_a.jpg';
    const video = '/api/v1/daily-call-monitoring/customers/c1/incident-attachments/c1_1_b.mov';
    const { container } = render(<IncidentAttachmentList attachments={[photo, video, 'https://old.example/report.pdf']} />);

    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:c1_1_a.jpg'));
    expect(resolveMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: /Attachment 3/ })).toHaveAttribute('href', 'https://old.example/report.pdf');

    fireEvent.click(screen.getByRole('button', { name: 'Open Video 2' }));
    await waitFor(() => expect(document.querySelector('video')?.getAttribute('src')).toBe('blob:c1_1_b.mov'));
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(document.querySelector('video')).toBeNull();
  });
});
