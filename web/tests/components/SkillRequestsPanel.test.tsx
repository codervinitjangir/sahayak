import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { SkillRequestsPanel } from '../../src/pages/admin/SkillRequestsPanel';
import { codeFromName, serviceRequestsService } from '../../src/services/serviceRequests.service';

vi.mock('../../src/services/serviceRequests.service', async (orig) => {
  const real = await orig<typeof import('../../src/services/serviceRequests.service')>();
  return { ...real, serviceRequestsService: { list: vi.fn(), decide: vi.fn() } };
});
vi.mock('../../src/services/admin.service', () => ({ adminService: { listCatalogue: vi.fn().mockResolvedValue([]) } }));

const svc = vi.mocked(serviceRequestsService);
const req = {
  id: 'r1', name: 'Car AC repair', note: '6 years at a garage', status: 'pending' as const, created_at: '2026-11-22T10:00:00Z',
  partner_id: 'p1', partner_name: 'Ravi', partner_phone: '+919000000000',
};

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SkillRequestsPanel />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  svc.list.mockResolvedValue({ items: [req], total: 1 });
  svc.decide.mockResolvedValue({ ...req, status: 'approved', service_code: 'car_ac_repair' });
});

describe('Skill requests panel (ADR-059)', () => {
  it('suggests a valid code from the name', () => {
    expect(codeFromName('Car AC repair')).toBe('car_ac_repair');
    expect(codeFromName('4x4 recovery!')).toBe('s_4x4_recovery');
  });

  it('approves a new service with name, code, category and price', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Review Car AC repair' }));
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect((approve as HTMLButtonElement).disabled).toBe(true); // no price, no reason yet
    fireEvent.change(screen.getByLabelText('Base price (₹)'), { target: { value: '799' } });
    fireEvent.change(screen.getByLabelText('Reason (audited)'), { target: { value: 'Checked his experience' } });
    fireEvent.click(approve);
    await waitFor(() => expect(svc.decide).toHaveBeenCalledWith('r1', {
      approve: true, reason: 'Checked his experience', code: 'car_ac_repair', name: 'Car AC repair',
      category_code: 'mechanical', base_price: '799', booking_only: false,
    }));
  });

  it('rejects with a reason that goes to the partner', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Review Car AC repair' }));
    fireEvent.click(screen.getByText('Reject', { selector: 'label' }));
    fireEvent.change(screen.getByLabelText(/sent to the partner/), { target: { value: 'Not in your area yet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(svc.decide).toHaveBeenCalledWith('r1', { approve: false, reason: 'Not in your area yet' }));
  });
});
