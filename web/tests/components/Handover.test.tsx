import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { HandoverButtons, ManagerHandovers, returnPairs } from '../../src/components/Handover';
import { fleetService, type FleetMember, type HandoverItem } from '../../src/services/fleet.service';
import { vehicleHistoryService } from '../../src/services/vehicleHistory.service';
import { ApiError } from '../../src/services/api';

// U2 rental hand-over (manager side), against mocks of the HANDOFF section 33 contract.
vi.mock('../../src/services/fleet.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/fleet.service')>();
  return { ...real, shrinkPhoto: async (f: Blob) => f, fleetService: Object.fromEntries(Object.keys(real.fleetService).map((k) => [k, vi.fn()])) };
});
vi.mock('../../src/services/vehicleHistory.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/vehicleHistory.service')>();
  return { ...real, vehicleHistoryService: { history: vi.fn(), updateService: vi.fn(), photoUrl: vi.fn() } };
});

const svc = vi.mocked(fleetService);
const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const arun: FleetMember = { id: 'm1', role: 'rider', name: 'Arun', phone: '+919000000002', vehicle_number: 'KA01FL0001', vehicle_name: 'Ola S1',
  vehicle_id: 'v1', service_due: false, joined_at: '', is_me: false } as FleetMember;
const h = (o: Partial<HandoverItem> = {}): HandoverItem => ({
  id: 'h1', member_id: 'm1', rider_name: 'Arun', vehicle_id: 'v1', vehicle_number: 'KA01FL0001', direction: 'out', state: 'open',
  started_at: '2026-12-01T06:00:00Z', done_at: null, odometer_km: null, note: null, warnings: [], tries: 0, has_photo: false,
  viewer: 'manager', can_show_code: false, ...o,
});
const photo = () => new File([new Uint8Array([0xff, 0xd8])], 'h.jpg', { type: 'image/jpeg' });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('HandoverButtons', () => {
  it('starts both directions', async () => {
    svc.startHandover.mockResolvedValue(h());
    wrap(<HandoverButtons member={arun} onError={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hand out KA01FL0001 to Arun' }));
    await waitFor(() => expect(svc.startHandover).toHaveBeenCalledWith('m1', 'out'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Take back KA01FL0001 from Arun' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Take back KA01FL0001 from Arun' }));
    await waitFor(() => expect(svc.startHandover).toHaveBeenCalledWith('m1', 'in'));
  });

  it('puts HANDOVER_NO_VEHICLE into words', async () => {
    svc.startHandover.mockRejectedValue(new ApiError(409, { code: 'HANDOVER_NO_VEHICLE', message: 'x' }));
    const onError = vi.fn();
    wrap(<HandoverButtons member={arun} onError={onError} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hand out KA01FL0001 to Arun' }));
    await waitFor(() => expect(onError).toHaveBeenLastCalledWith('This rider has not chosen a fleet vehicle yet.'));
  });

  it('hidden for a manager, a rider with no vehicle, or while one is open', () => {
    const { container, rerender } = wrap(<HandoverButtons member={{ ...arun, role: 'manager' }} onError={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<QueryClientProvider client={new QueryClient()}><HandoverButtons member={{ ...arun, vehicle_id: null }} onError={() => undefined} /></QueryClientProvider>);
    expect(container).toBeEmptyDOMElement();
    rerender(<QueryClientProvider client={new QueryClient()}><HandoverButtons member={arun} open={h()} onError={() => undefined} /></QueryClientProvider>);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ManagerHandovers', () => {
  it('nothing when hand-overs are off (FLEET_DISABLED)', async () => {
    svc.handovers.mockRejectedValue(new ApiError(404, { code: 'FLEET_DISABLED', message: 'x' }));
    const { container } = wrap(<ManagerHandovers />);
    await waitFor(() => expect(svc.handovers).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('an open hand-over: a refused photo, then an accepted one with the reading', async () => {
    svc.handovers.mockResolvedValue({ items: [h()], proof_enabled: true });
    svc.sendHandoverPhoto
      .mockResolvedValueOnce({ accepted: false, result: 'no_code', message: 'The code is not in the photo. Take it again.', warnings: [], handover: h({ tries: 1 }) })
      .mockResolvedValueOnce({ accepted: true, result: 'ok', message: 'Hand-out recorded.', warnings: ['Photo is a little dark.'], handover: h({ state: 'done' }) });
    wrap(<ManagerHandovers />);
    expect(await screen.findByTestId('open-handover')).toBeInTheDocument();
    const input = screen.getByLabelText('Hand out photo') as HTMLInputElement;
    expect(input).toHaveAttribute('capture', 'environment'); // camera, not gallery
    fireEvent.change(input, { target: { files: [photo()] } });
    expect(await screen.findByText('The code is not in the photo. Take it again.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Odometer (km, optional)'), { target: { value: '18250' } });
    fireEvent.change(input, { target: { files: [photo()] } });
    expect(await screen.findByText('Hand-out recorded.')).toBeInTheDocument();
    expect(screen.getByText('Photo is a little dark.')).toBeInTheDocument();
    expect(svc.sendHandoverPhoto).toHaveBeenLastCalledWith('h1', expect.anything(), 18250, null);
  });

  it('PROOF_TOO_MANY_TRIES tells the manager to start again', async () => {
    svc.handovers.mockResolvedValue({ items: [h()], proof_enabled: true });
    svc.sendHandoverPhoto.mockRejectedValue(new ApiError(429, { code: 'PROOF_TOO_MANY_TRIES', message: 'x' }));
    wrap(<ManagerHandovers />);
    fireEvent.change(await screen.findByLabelText('Hand out photo'), { target: { files: [photo()] } });
    expect(await screen.findByText('Too many tries. Cancel this hand-over and start again.')).toBeInTheDocument();
  });

  it('cancel asks first', async () => {
    svc.handovers.mockResolvedValue({ items: [h({ direction: 'in' })], proof_enabled: true });
    svc.cancelHandover.mockResolvedValue(h({ state: 'cancelled' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    wrap(<ManagerHandovers />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(confirm).toHaveBeenCalledWith('Cancel this return?');
    expect(svc.cancelHandover).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(svc.cancelHandover).toHaveBeenCalledWith('h1'));
  });

  it('after Take back, the out and in photos side by side', async () => {
    const out = h({ id: 'o1', state: 'done', done_at: '2026-12-01T07:00:00Z', has_photo: true, odometer_km: 18000 });
    const back = h({ id: 'i1', direction: 'in', state: 'done', done_at: '2026-12-02T07:00:00Z', has_photo: true, odometer_km: 18120 });
    expect(returnPairs([back, out]).map((p) => [p.out.id, p.in.id])).toEqual([['o1', 'i1']]);
    expect(returnPairs([out])).toEqual([]); // no return yet
    svc.handovers.mockResolvedValue({ items: [back, out], proof_enabled: true });
    vi.mocked(vehicleHistoryService.photoUrl).mockImplementation(async (r) => `https://x/${r.handoverId}.jpg`);
    wrap(<ManagerHandovers />);
    expect(await screen.findByTestId('handover-pair')).toBeInTheDocument();
    expect(await screen.findByAltText('Handed out photo')).toHaveAttribute('src', 'https://x/o1.jpg');
    expect(await screen.findByAltText('Returned photo')).toHaveAttribute('src', 'https://x/i1.jpg');
    expect(screen.getByText('18,120 km')).toBeInTheDocument();
  });
});
