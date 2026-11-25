import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ReportedMessagesPanel, reportsService } from '../../src/pages/admin/ReportedMessagesPanel';

const report = {
  id: 'm1', job_id: 'abcdef12-0000-0000-0000-000000000000', sender: 'partner' as const, body: 'Pay me cash instead',
  created_at: '2026-11-25T10:00:00Z', reason: 'asked_off_app_payment', reported_at: '2026-11-25T10:05:00Z',
  thread: [
    { id: 'm0', sender: 'owner' as const, body: 'Where are you?', created_at: '2026-11-25T09:59:00Z' },
    { id: 'm1', sender: 'partner' as const, body: 'Pay me cash instead', created_at: '2026-11-25T10:00:00Z' },
  ],
};

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ReportedMessagesPanel />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(reportsService, 'list').mockResolvedValue({ items: [report], total: 1 });
  vi.spyOn(reportsService, 'review').mockResolvedValue({ ...report, reviewed_at: '2026-11-25T11:00:00Z', outcome: 'action_taken' });
});

describe('Reported chat messages (ADR-058 amendment)', () => {
  it('shows the reason in words and who reported whom', async () => {
    renderPanel();
    expect(await screen.findByText(/Asked to pay outside the app · from the owner about the partner/)).toBeTruthy();
  });

  it('reviews with the whole thread and an audited note', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /Review report on job abcdef12/ }));
    expect(screen.getByText('Where are you?')).toBeTruthy();
    const act = screen.getByRole('button', { name: 'Action taken' }) as HTMLButtonElement;
    expect(act.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('What you did (audited)'), { target: { value: 'Warned the partner' } });
    fireEvent.click(act);
    await waitFor(() => expect(reportsService.review).toHaveBeenCalledWith('m1', 'action_taken', 'Warned the partner'));
  });
});
