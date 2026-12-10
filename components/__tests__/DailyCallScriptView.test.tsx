import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DailyCallScriptView from '../DailyCallScriptView';

const fetchDailyCallScriptsMock = vi.fn();
const saveDailyCallScriptMock = vi.fn();

vi.mock('../../services/dailyCallScriptService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/dailyCallScriptService')>();
  return {
    ...actual,
    fetchDailyCallScripts: (...args: unknown[]) => fetchDailyCallScriptsMock(...args),
    saveDailyCallScript: (...args: unknown[]) => saveDailyCallScriptMock(...args),
  };
});

const greenPriority = {
  listKey: 'priority',
  colorKey: 'green',
  script: 'Good morning sir/madam, thank you for your order this month.',
  updatedAt: '2026-12-09 09:00:00',
  updatedByName: 'Owner Name',
};

describe('DailyCallScriptView', () => {
  afterEach(() => {
    cleanup();
    fetchDailyCallScriptsMock.mockReset();
    saveDailyCallScriptMock.mockReset();
  });

  it('shows staff the script for each list and color, read-only', async () => {
    fetchDailyCallScriptsMock.mockResolvedValue({ 'priority:green': greenPriority });
    render(<DailyCallScriptView canEdit={false} />);

    const green = await screen.findByTestId('daily-call-script-priority-green');
    expect(within(green).getByText(greenPriority.script)).toBeInTheDocument();
    expect(within(green).getByText(/Updated .*2026.* by Owner Name/)).toBeInTheDocument();
    expect(within(screen.getByTestId('daily-call-script-priority-yellow')).getByText('No script yet.')).toBeInTheDocument();
    expect(screen.getByTestId('daily-call-script-recovery-all')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-call-script-recovery-purple')).not.toBeInTheDocument();
    expect(screen.getByTestId('daily-call-script-verified-all')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-call-script-verified-green')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /call script for/i })).not.toBeInTheDocument();
  });

  it('lets the owner add a script for a list and color', async () => {
    fetchDailyCallScriptsMock.mockResolvedValue({});
    saveDailyCallScriptMock.mockResolvedValue({ ...greenPriority, colorKey: 'yellow', script: 'Hello po, we miss you.' });
    render(<DailyCallScriptView canEdit />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add call script for Priority List, yellow customers' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Call script for Priority List, yellow customers' }), { target: { value: '  Hello po, we miss you.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save script' }));

    await waitFor(() => expect(saveDailyCallScriptMock).toHaveBeenCalledWith('priority', 'yellow', 'Hello po, we miss you.'));
    expect(await within(screen.getByTestId('daily-call-script-priority-yellow')).findByText('Hello po, we miss you.')).toBeInTheDocument();
  });

  it('keeps the editor open and shows the error when saving fails', async () => {
    fetchDailyCallScriptsMock.mockResolvedValue({});
    saveDailyCallScriptMock.mockRejectedValue(new Error('Master user access is required'));
    render(<DailyCallScriptView canEdit />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add call script for Verified Prospects' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Call script for Verified Prospects' }), { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save script' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Master user access is required');
    expect(screen.getByRole('button', { name: 'Save script' })).toBeInTheDocument();
  });

  it('shows a retry when scripts fail to load', async () => {
    fetchDailyCallScriptsMock.mockRejectedValueOnce(new Error('Network down')).mockResolvedValueOnce({ 'priority:green': greenPriority });
    render(<DailyCallScriptView canEdit={false} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(greenPriority.script)).toBeInTheDocument();
  });
});
