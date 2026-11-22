import { apiClient } from './api';

// ADR-059. Staff review partners' requests for skills that are not in the catalogue.

export type ServiceRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AdminServiceRequest {
  id: string;
  name: string;
  note?: string | null;
  status: ServiceRequestStatus;
  service_code?: string | null;
  decision_note?: string | null;
  created_at: string;
  decided_at?: string | null;
  partner_id: string;
  partner_name: string;
  partner_phone: string;
}

export type ServiceRequestDecision =
  | { approve: false; reason: string }
  | { approve: true; reason: string; existing_code: string }
  | { approve: true; reason: string; code: string; name: string; category_code: string; base_price: string; booking_only: boolean };

export const serviceRequestsService = {
  async list(status: ServiceRequestStatus): Promise<{ items: AdminServiceRequest[]; total: number }> {
    const res = await apiClient<{ items: AdminServiceRequest[]; total: number }>(
      `/admin/service-requests?status=${status}`, { method: 'GET' });
    return res.data;
  },
  async decide(id: string, body: ServiceRequestDecision): Promise<AdminServiceRequest> {
    const res = await apiClient<AdminServiceRequest>(`/admin/service-requests/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return res.data;
  },
};

/** "Car AC repair" -> "car_ac_repair", the server's code rule (3 to 40, lower_snake_case). */
export function codeFromName(name: string): string {
  const c = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return /^[a-z]/.test(c) ? c : `s_${c}`.slice(0, 40);
}

export const CODE_RE = /^[a-z][a-z0-9_]{2,39}$/;
