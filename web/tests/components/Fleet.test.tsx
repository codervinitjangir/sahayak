import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { FleetPage } from '../../src/pages/owner/FleetPage';
import { FleetLink } from '../../src/components/FleetLink';
import { ManagerProof, PartnerProof, RiderProof, StaffProof } from '../../src/components/Proof';
import { FleetHeroLine } from '../../src/pages/landing/Hero';
import { EstimateRule, OwnerSafeguards, PartnerPriceRequest } from '../../src/components/JobSafeguards';
import { fleetService, jobsCsv, minutesText, type FleetJob, type JobProof, type MyFleet } from '../../src/services/fleet.service';
import { safeguardsService } from '../../src/services/safeguards.service';
import { ApiError } from '../../src/services/api';

vi.mock('../../src/services/fleet.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/fleet.service')>();
  return {
    ...real,
    shrinkPhoto: async (f: Blob) => f,
    fleetService: Object.fromEntries(Object.keys(real.fleetService).map((k) => [k, vi.fn()])),
  };
});
vi.mock('../../src/services/safeguards.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/safeguards.service')>();
  return { ...real, safeguardsService: { get: vi.fn(), decidePrice: vi.fn(), proposePrice: vi.fn(), requestNewPartner: vi.fn(), photoUrl: vi.fn() } };
});
vi.mock('../../src/features/vehicles/hooks', () => ({
  useVehicles: () => ({ data: [{ id: 'v1', vehicle_number: 'KA01FL0001', make: 'Ola', model: 'S1', vehicle_type: 'two_wheeler' }], isLoading: false }),
  useCreateVehicle: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const svc = vi.mocked(fleetService);
const wrap = (ui: React.ReactElement) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);

const none: MyFleet = { enabled: true, proof_enabled: true, fleet: null, role: null, vehicle_id: null };
const manager: MyFleet = { ...none, role: 'manager', fleet: { id: 'f1', name: 'Speedy Riders', join_code: 'AB2CD3EF', proof_required: true } };
const job: FleetJob = {
  id: 'j1', status: 'in_progress', service_name: 'Puncture', vehicle_number: 'KA01FL0001', rider_name: 'Ravi', rider_phone: '+919000000001',
  partner_name: 'Manju', address: 'MG Road', issue: null, price_estimate: '200', price_final: null, requested_at: '2026-12-01T06:00:00Z',
  accepted_at: '2026-12-01T06:05:00Z', started_at: '2026-12-01T06:30:00Z', completed_at: null, cancelled_at: null,
  price_waiting: true, proof: 'needs_review', needs_you: true,
};
const proof: JobProof = {
  job_id: 'j1', required: true, state: 'waiting', viewer: 'partner', fleet_name: 'Speedy Riders', next_stage: 'before', can_send_now: true,
  attempts: [], override_reason: null, override_at: null,
};
const attempt = {
  id: 'a1', stage: 'after' as const, result: 'ACCEPTED', message: 'Photo accepted.', warnings: ['Looks like a screenshot, not a camera photo.'],
  review: 'pending' as const, review_note: null, photo_id: 'p1', sha256: 'x', created_at: '2026-12-01T06:40:00Z',
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe('FleetLink', () => {
  it('is hidden when the feature is off, and on home for people without a fleet', async () => {
    svc.me.mockResolvedValue({ ...none, enabled: false });
    const { container, unmount } = wrap(<FleetLink />);
    await waitFor(() => expect(svc.me).toHaveBeenCalled());
    expect(container.querySelector('a')).toBeNull();
    unmount();
    svc.me.mockResolvedValue(none);
    const second = wrap(<FleetLink membersOnly />);
    await waitFor(() => expect(svc.me).toHaveBeenCalledTimes(2));
    expect(second.container.querySelector('a')).toBeNull();
  });
});

describe('FleetPage', () => {
  it('joins with the code and the chosen vehicle, and says what the manager will see', async () => {
    svc.me.mockResolvedValue(none);
    svc.join.mockResolvedValue(manager);
    wrap(<FleetPage />);
    expect(await screen.findByText(/this vehicle only/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Code from your manager'), { target: { value: 'ab2cd3ef' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join fleet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('choose your vehicle');
    expect(svc.join).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Which vehicle belongs to the fleet?'), { target: { value: 'v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join fleet' }));
    await waitFor(() => expect(svc.join).toHaveBeenCalledWith('ab2cd3ef', 'v1'));
  });

  it('shows the server reason when joining fails', async () => {
    svc.me.mockResolvedValue(none);
    svc.create.mockRejectedValue(new ApiError(409, { code: 'FLEET_ALREADY_MEMBER', message: 'You are already in a fleet.' }));
    wrap(<FleetPage />);
    fireEvent.change(await screen.findByLabelText('Fleet name'), { target: { value: 'Speedy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start a fleet' }));
    expect(await screen.findByText('You are already in a fleet.')).toBeTruthy();
  });

  it('manager sees what needs them, opens it, and approves the price', async () => {
    svc.me.mockResolvedValue(manager);
    svc.jobs.mockResolvedValue({ items: [job], has_more: false });
    svc.job.mockResolvedValue({
      job, timeline: [{ status: 'requested', at: job.requested_at }], price_allowed_max: '200', proof: { ...proof, viewer: 'manager' },
      revisions: [{ id: 'r1', proposed_amount: '450', reason: 'new tube needed', status: 'pending', created_at: job.requested_at }],
    });
    vi.mocked(safeguardsService.decidePrice).mockResolvedValue({} as never);
    wrap(<FleetPage />);
    expect(await screen.findByText('Price waiting')).toBeTruthy();
    expect(screen.getByText('Check photo')).toBeTruthy();
    fireEvent.click(screen.getByText('KA01FL0001'));
    expect(await screen.findByText(/asks for ₹450/)).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(safeguardsService.decidePrice).toHaveBeenCalledWith('j1', 'r1', true));
  });

  it('report shows sample sizes and nothing invented when empty', async () => {
    svc.me.mockResolvedValue(manager);
    svc.jobs.mockResolvedValue({ items: [], has_more: false });
    const zero = { count: 0, median_min: null, slowest_min: null };
    svc.report.mockResolvedValue({
      days: 30, from_at: '', breakdowns: 0, completed: 0, cancelled: 0, no_mechanic: 0, live: 0, to_accept: zero, to_start: zero, to_fixed: zero,
      total_cost: '0', average_cost: null, repeat_vehicles: [], proven: 0, not_proven: 0, photos_refused: 0, truncated: false, note: 'Counted from requests.',
    });
    wrap(<FleetPage />);
    expect(await screen.findByText('No scooter is stopped right now.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    expect(await screen.findByText('Counted from requests.')).toBeTruthy();
    expect(screen.getAllByText('no breakdowns to measure yet')).toHaveLength(3);
    // Three medians plus the empty per-day chart.
    expect(screen.getAllByText('—')).toHaveLength(4);
    expect(screen.queryByTestId('fixed-in-chart')).toBeNull();
  });

  it('shows how it works before anyone has joined, and on an empty live list', async () => {
    svc.me.mockResolvedValue(none);
    wrap(<FleetPage />);
    expect(await screen.findByRole('region', { name: 'How it works' })).toBeTruthy();
    expect(screen.getByText('Riders join with your code')).toBeTruthy();
  });

  it('report draws one bar per day with the counts beside it', async () => {
    svc.me.mockResolvedValue(manager);
    svc.jobs.mockResolvedValue({ items: [], has_more: false });
    const zero = { count: 0, median_min: null, slowest_min: null };
    svc.report.mockResolvedValue({
      days: 7, from_at: '', breakdowns: 3, completed: 2, cancelled: 1, no_mechanic: 0, live: 0, to_accept: zero, to_start: zero, to_fixed: zero,
      total_cost: '0', average_cost: null, repeat_vehicles: [], proven: 0, not_proven: 0, photos_refused: 0, truncated: false, note: 'n',
      daily: [{ day: '2026-11-30', breakdowns: 2, fixed: 1, fixed_median_min: 42 }, { day: '2026-12-01', breakdowns: 1, fixed: 0, fixed_median_min: null }],
    });
    wrap(<FleetPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Report' }));
    const chart = await screen.findByTestId('fixed-in-chart');
    expect(chart.querySelectorAll('li')).toHaveLength(2);
    expect(chart.textContent).toContain('42 min');
    expect(chart.textContent).toContain('1/2 fixed');
    expect(chart.textContent).toContain('0/1 fixed');
  });
});

describe('RiderProof', () => {
  it('shows nothing on an ordinary job and asks for no code', async () => {
    svc.proof.mockResolvedValue({ ...proof, required: false });
    const { container } = wrap(<RiderProof jobId="j1" />);
    await waitFor(() => expect(svc.proof).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    expect(svc.proofCode).not.toHaveBeenCalled();
  });

  it('shows the code, replaces it, and takes it away when the connection fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    svc.proof.mockResolvedValue({ ...proof, viewer: 'owner' });
    svc.proofCode.mockResolvedValueOnce({ stage: 'before', qr: 'data:one', refresh_in: 30 })
      .mockResolvedValueOnce({ stage: 'before', qr: 'data:two', refresh_in: 30 })
      .mockRejectedValue(new Error('offline'));
    wrap(<RiderProof jobId="j1" />);
    expect(await screen.findByAltText(/Live code for the before photo/)).toHaveAttribute('src', 'data:one');
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.getByAltText(/Live code/)).toHaveAttribute('src', 'data:two');
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.queryByAltText(/Live code/)).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('No connection');
  });

  it('does not ask for a code while the step is closed', async () => {
    svc.proof.mockResolvedValue({ ...proof, viewer: 'owner', next_stage: 'after', can_send_now: false });
    wrap(<RiderProof jobId="j1" />);
    expect(await screen.findByText(/Give your start code first/)).toBeTruthy();
    expect(svc.proofCode).not.toHaveBeenCalled();
  });
});

describe('PartnerProof', () => {
  it('sends the photo for the open step and shows why it was refused', async () => {
    svc.proof.mockResolvedValue(proof);
    svc.sendPhoto.mockResolvedValue({ accepted: false, attempt: { ...attempt, result: 'EXPIRED_CODE', message: 'This photo is too old.', warnings: [] }, proof });
    wrap(<PartnerProof jobId="j1" />);
    const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    fireEvent.change(await screen.findByLabelText('Before photo'), { target: { files: [file] } });
    await waitFor(() => expect(svc.sendPhoto).toHaveBeenCalledWith('j1', 'before', file));
    expect(await screen.findByRole('alert')).toHaveTextContent('This photo is too old.');
  });

  it('never shows the rider code to the mechanic', async () => {
    svc.proof.mockResolvedValue(proof);
    wrap(<PartnerProof jobId="j1" />);
    await screen.findByRole('button', { name: 'Take before photo' });
    expect(svc.proofCode).not.toHaveBeenCalled();
  });
});

describe('ManagerProof', () => {
  it('shows a large preview that opens the photo full size', async () => {
    vi.mocked(safeguardsService.photoUrl).mockResolvedValue('https://img.test/p1.jpg');
    wrap(<ManagerProof proof={{ ...proof, state: 'needs_review', attempts: [attempt] }} live onChanged={() => {}} />);
    const img = await screen.findByAltText('After proof photo');
    expect(img.getAttribute('src')).toBe('https://img.test/p1.jpg');
    expect(screen.getByRole('button', { name: 'Open the after photo full size' })).toBeTruthy();
  });

  it('answers a warning', async () => {
    svc.review.mockResolvedValue(proof);
    const changed = vi.fn();
    wrap(<ManagerProof proof={{ ...proof, state: 'needs_review', attempts: [attempt] }} live onChanged={changed} />);
    expect(screen.getByText(/Looks like a screenshot/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reject, take again' }));
    await waitFor(() => expect(svc.review).toHaveBeenCalledWith('j1', 'a1', false));
    await waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it('continues without proof only with a reason, after saying it is for ever', async () => {
    svc.override.mockResolvedValue(proof);
    wrap(<ManagerProof proof={proof} live onChanged={vi.fn()} />);
    fireEvent.click(screen.getByText(/Continue without proof/));
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue without proof' }));
    expect(svc.override).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Why continue/), { target: { value: 'phone is broken' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue without proof' }));
    await waitFor(() => expect(svc.override).toHaveBeenCalledWith('j1', 'phone is broken'));
  });

  it('a finished job offers no way to change its proof', () => {
    wrap(<ManagerProof proof={{ ...proof, state: 'not_proven' }} live={false} onChanged={vi.fn()} />);
    expect(screen.queryByText(/Continue without proof/)).toBeNull();
  });
});

describe('price on a fleet job', () => {
  const base = {
    job_id: 'j1', status: 'in_progress', price_estimate: '200', price_allowed_max: '200', price_ceiling: '5000', revisions: [], photos_required: false, photos: [],
    new_partner_available_at: null, can_request_new_partner: false, price_decided_by: 'fleet_manager' as const,
    pending_revision: { id: 'r1', proposed_amount: '450', reason: 'tube', status: 'pending' as const, created_at: '' },
  };
  it('the rider sees it but cannot answer', async () => {
    vi.mocked(safeguardsService.get).mockResolvedValue(base);
    wrap(<OwnerSafeguards jobId="j1" />);
    expect(await screen.findByText(/Your fleet manager decides/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
  it('the estimate line names the manager, not the rider', async () => {
    vi.mocked(safeguardsService.get).mockResolvedValue(base);
    wrap(<EstimateRule jobId="j1" />);
    expect(await screen.findByText(/needs your fleet manager's approval/)).toBeTruthy();
    expect(screen.queryByText(/10%/)).toBeNull();
  });
  it('the mechanic is told who to ask', async () => {
    vi.mocked(safeguardsService.get).mockResolvedValue({ ...base, pending_revision: null });
    wrap(<PartnerPriceRequest jobId="j1" />);
    expect(await screen.findByRole('button', { name: 'Ask fleet manager to approve' })).toBeTruthy();
  });
});

describe('helpers', () => {
  it('minutes', () => {
    expect([minutesText(null), minutesText(4.4), minutesText(80), minutesText(119.7)]).toEqual(['—', '4 min', '1 h 20 min', '2 h 0 min']);
  });
  it('a spreadsheet never runs a rider name as a formula', () => {
    const csv = jobsCsv([{ ...job, rider_name: '=HYPERLINK("x")', vehicle_number: 'KA,01' }]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"KA,01"');
  });
});

describe('StaffProof', () => {
  it('shows a fleet job proof read-only, and nothing on an ordinary job', async () => {
    svc.proof.mockResolvedValue({ ...proof, viewer: 'staff', state: 'needs_review', attempts: [attempt] });
    const { unmount } = wrap(<StaffProof jobId="j1" />);
    expect(await screen.findByText(/Fleet proof · Speedy Riders/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Photo is fine' })).toBeNull();
    unmount();
    svc.proof.mockResolvedValue({ ...proof, required: false, attempts: [] });
    const { container } = wrap(<StaffProof jobId="j2" />);
    await waitFor(() => expect(svc.proof).toHaveBeenCalledWith('j2'));
    expect(container.textContent).toBe('');
  });
});

describe('FleetHeroLine', () => {
  it('stays hidden and calls nothing for a visitor', () => {
    const { container } = wrap(<FleetHeroLine />);
    expect(container.textContent).toBe('');
    expect(svc.me).not.toHaveBeenCalled();
  });
});

describe('FleetPage People: vehicle history and service due', () => {
  it('links each member vehicle to its history and shows the server-sent Service due badge', async () => {
    svc.me.mockResolvedValue(manager);
    svc.jobs.mockResolvedValue({ items: [], has_more: false });
    svc.members.mockResolvedValue([
      { id: 'm1', role: 'rider', name: 'Arun', phone: '+919000000002', vehicle_number: 'KA01FL0001', vehicle_name: 'Ola S1', vehicle_id: 'v1', service_due: true, joined_at: '2026-11-01T00:00:00Z', is_me: false },
      { id: 'm2', role: 'rider', name: 'Old app', phone: '+919000000003', vehicle_number: 'KA01FL0002', vehicle_name: null, joined_at: '2026-11-01T00:00:00Z', is_me: false },
    ]);
    wrap(<FleetPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'People' }));
    const link = await screen.findByRole('link', { name: 'History of KA01FL0001' });
    expect(link).toHaveAttribute('href', '/owner/fleet/vehicles/v1');
    expect(screen.getAllByText('Service due')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'History of KA01FL0002' })).not.toBeInTheDocument();
  });
});
