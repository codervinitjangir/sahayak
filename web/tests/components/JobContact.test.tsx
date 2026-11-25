import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { JobChat, OwnerLiveSpot } from '../../src/components/JobContact';
import { arrivalText, directionsUrl, freshness, jobContactService } from '../../src/services/jobContact.service';

vi.mock('../../src/services/jobContact.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/jobContact.service')>();
  return {
    ...real,
    jobContactService: { listMessages: vi.fn(), sendMessage: vi.fn(), reportMessage: vi.fn(), getOwnerLocation: vi.fn(), shareOwnerLocation: vi.fn() },
  };
});

const svc = vi.mocked(jobContactService);
const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  svc.listMessages.mockResolvedValue({
    can_send: true,
    items: [
      { id: 'm1', sender: 'partner', mine: false, body: 'Reaching in 5', created_at: '2026-11-25T10:00:00Z' },
      { id: 'm2', sender: 'owner', mine: true, body: 'Blue gate', created_at: '2026-11-25T10:01:00Z' },
    ],
  });
  svc.sendMessage.mockResolvedValue({ id: 'm3', sender: 'owner', mine: true, body: 'ok', created_at: '2026-11-25T10:02:00Z' });
  svc.reportMessage.mockResolvedValue(undefined);
});

describe('web job chat (ADR-058)', () => {
  it('shows the thread, sends, and reports only the other side', async () => {
    wrap(<JobChat jobId="j1" status="partner_en_route" otherSide="partner" />);
    expect(await screen.findByText('Reaching in 5')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Report this message' })).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '  near the temple ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(svc.sendMessage).toHaveBeenCalledWith('j1', 'near the temple'));

    fireEvent.click(screen.getByRole('button', { name: 'Report this message' }));
    fireEvent.click(screen.getByRole('button', { name: 'Asked to pay outside the app' }));
    await waitFor(() => expect(svc.reportMessage).toHaveBeenCalledWith('j1', 'm1', 'asked_off_app_payment'));
    expect(await screen.findByText('· Reported')).toBeTruthy();
  });

  it('is read-only after the job', async () => {
    svc.listMessages.mockResolvedValue({ can_send: false, items: [] });
    wrap(<JobChat jobId="j1" status="completed" otherSide="owner" />);
    expect(await screen.findByText(/read-only/)).toBeTruthy();
    expect(screen.queryByLabelText('Message')).toBeNull();
  });
});

describe('owner live spot and live ETA (ADR-057, ADR-060)', () => {
  it('gives the partner directions to a fresh owner fix', async () => {
    svc.getOwnerLocation.mockResolvedValue({ sharing: true, lat: 12.97, lng: 77.59, accuracy_m: 12, updated_at: new Date().toISOString() });
    wrap(<OwnerLiveSpot jobId="j1" status="partner_en_route" />);
    const link = await screen.findByRole('link', { name: /Directions/ });
    expect(link.getAttribute('href')).toBe(directionsUrl(12.97, 77.59));
  });

  it('prefers the live figure and falls back to the offer-time one', () => {
    expect(arrivalText({ live_eta_min: 7, distance_km: 2.34 }, 15)).toBe('About 7 min · 2.3 km');
    expect(arrivalText({ live_eta_min: 0, distance_km: 0.1 }, 15)).toBe('Arriving now');
    expect(arrivalText({ live_eta_min: null }, 15)).toBe('About 15 min');
    expect(arrivalText(undefined, null)).toBeNull();
    expect(freshness(new Date(Date.now() - 90_000).toISOString())).toBe('updated 2 min ago');
  });
});
