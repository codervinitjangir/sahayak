import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { HistoryProofBadge, ServiceDueBadge, ServiceSettingsModal, VehicleHistoryList } from '../../src/components/VehicleHistory';
import { itemPhotos, servicePayload, validateService, vehicleHistoryService, type HistoryItem, type VehicleHistory } from '../../src/services/vehicleHistory.service';
import { ApiError } from '../../src/services/api';

// U1 vehicle history and U3 service due, against mocks of the HANDOFF section 33 contract.
vi.mock('../../src/services/vehicleHistory.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/vehicleHistory.service')>();
  return { ...real, vehicleHistoryService: { history: vi.fn(), updateService: vi.fn(), photoUrl: vi.fn() } };
});

const svc = vi.mocked(vehicleHistoryService);
const wrap = (ui: React.ReactElement) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);

const vehicle = { id: 'v1', vehicle_number: 'KA01AB1234', make: 'Honda', model: 'Activa', odometer_km: 18250, service_interval_km: 3000,
  last_service_km: 15000, next_service_km: 18000, service_due: true };
const repair = (id: string, proof: HistoryItem['proof'], extra: Partial<HistoryItem> = {}): HistoryItem => ({
  kind: 'repair', job_id: id, service_name: 'Puncture', status: 'completed', at: '2026-11-20T09:00:00Z',
  completed_at: '2026-11-20T10:00:00Z', partner_name: 'Ravi (Ravi Auto Works)', price_estimate: '400', price_final: '450', is_fleet_job: true,
  proof, photos: proof === 'proven' ? [{ stage: 'before', photo_id: 'p1' }, { stage: 'after', photo_id: 'p2' }] : [],
  ...extra,
});
const handover = (o: Partial<HistoryItem> = {}): HistoryItem => ({
  kind: 'handover_out', handover_id: 'h1', at: '2026-11-18T08:00:00Z', status: 'done', rider_name: 'Arun', odometer_km: 18100,
  proof: 'proven', photos: [], has_photo: true, ...o,
});
const page = (items: HistoryItem[], next_before: string | null = null): VehicleHistory => ({ vehicle, viewer: 'owner', items, next_before });

beforeEach(() => vi.clearAllMocks());

describe('VehicleHistoryList', () => {
  it('lists rows with the three badge states, the service facts and the due badge', async () => {
    svc.history.mockResolvedValue(page([repair('j1', 'proven'), repair('j2', 'not_proven'), repair('j3', 'not_required', { service_name: 'Battery' })]));
    wrap(<VehicleHistoryList scope="owner" vehicleId="v1" />);
    expect(await screen.findByText('KA01AB1234')).toBeInTheDocument();
    expect(screen.getAllByTestId('history-row')).toHaveLength(3);
    expect(screen.getByText('Proven')).toBeInTheDocument();
    expect(screen.getByText('Not proven')).toBeInTheDocument();
    expect(screen.getAllByText(/^(Proven|Not proven)$/)).toHaveLength(2); // none for not_required
    expect(screen.getByText('Service due')).toBeInTheDocument();
    expect(screen.getByText(/Next service at 18,000 km/)).toBeInTheDocument();
    expect(screen.getAllByText('₹450')).toHaveLength(3);
    expect(svc.history).toHaveBeenCalledWith('owner', 'v1', null);
  });

  it('shows hand-overs with the reading, and opens job photos by id', async () => {
    svc.history.mockResolvedValue(page([repair('j1', 'proven'), handover()]));
    svc.photoUrl.mockImplementation(async (r) => `https://x/${r.photoId ?? r.handoverId}.jpg`);
    wrap(<VehicleHistoryList scope="fleet" vehicleId="v1" />);
    expect(await screen.findByText('Handed out')).toBeInTheDocument();
    expect(screen.getByText(/Arun/)).toBeInTheDocument();
    expect(screen.getByText('18,100 km')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See 2 photos' }));
    expect(await screen.findByAltText('Before photo')).toHaveAttribute('src', 'https://x/p1.jpg');
    expect(await screen.findByAltText('After photo')).toHaveAttribute('src', 'https://x/p2.jpg');
    expect(svc.photoUrl).toHaveBeenCalledWith({ label: 'Before', jobId: 'j1', photoId: 'p1' });
    expect(svc.history).toHaveBeenCalledWith('fleet', 'v1', null);
  });

  it('a photo that cannot open says it was deleted after 90 days', async () => {
    svc.history.mockResolvedValue(page([handover()]));
    svc.photoUrl.mockRejectedValue(new ApiError(404, { code: 'PHOTO_NOT_FOUND', message: 'x' }));
    wrap(<VehicleHistoryList scope="fleet" vehicleId="v1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'See photo' }));
    expect(await screen.findByText(/Photos are deleted 90 days after the job/)).toBeInTheDocument();
    expect(svc.photoUrl).toHaveBeenCalledWith({ label: 'Handed out', handoverId: 'h1' });
  });

  it('an open hand-over says it is waiting; a cancelled one says cancelled', async () => {
    svc.history.mockResolvedValue(page([handover({ status: 'open', has_photo: false, handover_id: 'h2' }), handover({ kind: 'handover_in', status: 'cancelled', has_photo: false, handover_id: 'h3' })]));
    wrap(<VehicleHistoryList scope="fleet" vehicleId="v1" />);
    expect(await screen.findByText(/waiting for the photo/)).toBeInTheDocument();
    expect(screen.getByText(/cancelled/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /See/ })).not.toBeInTheDocument();
  });

  it('pages with Load more using next_before', async () => {
    svc.history
      .mockResolvedValueOnce(page([repair('j1', 'proven')], '2026-11-20T10:00:00+05:30'))
      .mockResolvedValueOnce(page([repair('j2', 'not_proven', { service_name: 'Chain' })]));
    wrap(<VehicleHistoryList scope="owner" vehicleId="v1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Chain')).toBeInTheDocument();
    expect(svc.history).toHaveBeenLastCalledWith('owner', 'v1', '2026-11-20T10:00:00+05:30');
    expect(screen.getAllByTestId('history-row')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    svc.history.mockResolvedValue(page([]));
    wrap(<VehicleHistoryList scope="owner" vehicleId="v1" />);
    expect(await screen.findByText('No repairs or hand-overs yet.')).toBeInTheDocument();
  });

  it('says not available on 404 (same message whether missing or not yours)', async () => {
    svc.history.mockRejectedValue(new ApiError(404, { code: 'VEHICLE_NOT_FOUND', message: 'Vehicle not found' }));
    wrap(<VehicleHistoryList scope="fleet" vehicleId="v9" />);
    expect(await screen.findByText('This vehicle’s history is not available.')).toBeInTheDocument();
  });
});

describe('badges and helpers', () => {
  it('render nothing when not required, not due, or not enough numbers (null)', () => {
    const { container } = render(<><HistoryProofBadge state="not_required" /><ServiceDueBadge due={false} /><ServiceDueBadge due={null} /></>);
    expect(container).toBeEmptyDOMElement();
  });

  it('itemPhotos: job photos by id, a hand-over photo only when kept', () => {
    expect(itemPhotos(repair('j1', 'proven')).map((p) => p.label)).toEqual(['Before', 'After']);
    expect(itemPhotos(handover({ has_photo: false }))).toEqual([]);
  });
});

describe('service settings', () => {
  it('validates odometer and interval', () => {
    expect(validateService({ odometer: '12.5', interval: '' }, null).odometer).toMatch(/whole/);
    expect(validateService({ odometer: '100', interval: '' }, 200).odometer).toMatch(/cannot go below/);
    expect(validateService({ odometer: '', interval: '400' }, null).interval).toMatch(/between 500/i);
    expect(validateService({ odometer: '', interval: '20001' }, null).interval).toMatch(/between 500/i);
    expect(validateService({ odometer: '300', interval: '3000' }, 200)).toEqual({});
  });

  it('sends only changed fields, and null to switch the reminder off', () => {
    const cur = { odometer_km: 100, service_interval_km: 3000 };
    expect(servicePayload({ odometer: '100', interval: '3000' }, cur)).toEqual({});
    expect(servicePayload({ odometer: '150', interval: '' }, cur)).toEqual({ odometer_km: 150, service_interval_km: null });
  });

  it('shows ODOMETER_WENT_DOWN from the server', async () => {
    svc.updateService.mockRejectedValue(new ApiError(422, { code: 'ODOMETER_WENT_DOWN', message: 'x' }));
    wrap(<ServiceSettingsModal vehicle={{ id: 'v1', odometer_km: null, service_interval_km: null }} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Odometer (km)'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The reading cannot go below the last one saved.')).toBeInTheDocument();
    expect(svc.updateService).toHaveBeenCalledWith('v1', { odometer_km: 50 });
  });

  it('blocks a bad interval before sending', async () => {
    wrap(<ServiceSettingsModal vehicle={{ id: 'v1', odometer_km: 10, service_interval_km: null }} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Service every … km'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText(/between 500/i)).toBeInTheDocument());
    expect(svc.updateService).not.toHaveBeenCalled();
  });

  it('Mark serviced sends the current reading as last_service_km', async () => {
    svc.updateService.mockResolvedValue({});
    const onClose = vi.fn();
    wrap(<ServiceSettingsModal vehicle={{ id: 'v1', odometer_km: 3100, service_interval_km: 3000, last_service_km: 0, next_service_km: 3000 }} onClose={onClose} />);
    expect(screen.getByText(/Last serviced at 0 km/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark serviced' }));
    await waitFor(() => expect(svc.updateService).toHaveBeenCalledWith('v1', { last_service_km: 3100 }));
    expect(onClose).toHaveBeenCalled();
  });

  it('Mark serviced needs a reading first', async () => {
    wrap(<ServiceSettingsModal vehicle={{ id: 'v1', odometer_km: null, service_interval_km: null }} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark serviced' }));
    expect(await screen.findByText('Enter the odometer reading first.')).toBeInTheDocument();
    expect(svc.updateService).not.toHaveBeenCalled();
  });
});
