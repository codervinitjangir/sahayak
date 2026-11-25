import { apiClient } from './api';

// ADR-057 owner live location, ADR-058 job chat (and its report amendment).
// Owner and the accepted partner only; the server answers 404 to anyone else.

export interface OwnerLocation {
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
  updated_at?: string | null;
  sharing: boolean;
}

export interface JobMessage {
  id: string;
  sender: 'owner' | 'partner';
  mine: boolean;
  body: string;
  created_at: string;
}

export interface JobMessageList {
  items: JobMessage[];
  can_send: boolean;
}

export type ReportReason = 'abusive' | 'harassment' | 'asked_off_app_payment' | 'spam' | 'other';

export const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'abusive', label: 'Abusive or rude' },
  { reason: 'harassment', label: 'Harassment' },
  { reason: 'asked_off_app_payment', label: 'Asked to pay outside the app' },
  { reason: 'spam', label: 'Spam' },
  { reason: 'other', label: 'Something else' },
];

export const ACTIVE_STATUSES = ['assigned', 'partner_en_route', 'in_progress'];
export const isActiveStatus = (s?: string | null) => !!s && ACTIVE_STATUSES.includes(s);
/** Seconds between owner fixes; the same 15 s as the app. */
export const OWNER_SHARE_INTERVAL_MS = 15000;
export const MESSAGE_MAX = 500;

export const jobContactService = {
  async shareOwnerLocation(jobId: string, lat: number, lng: number, accuracy_m?: number | null): Promise<OwnerLocation> {
    const res = await apiClient<OwnerLocation>(`/jobs/${jobId}/owner-location`, {
      method: 'PUT',
      body: JSON.stringify({ lat, lng, accuracy_m: accuracy_m ?? null }),
    });
    return res.data;
  },
  async getOwnerLocation(jobId: string): Promise<OwnerLocation> {
    const res = await apiClient<OwnerLocation>(`/jobs/${jobId}/owner-location`, { method: 'GET' });
    return res.data;
  },
  async listMessages(jobId: string): Promise<JobMessageList> {
    const res = await apiClient<JobMessageList>(`/jobs/${jobId}/messages`, { method: 'GET' });
    return res.data;
  },
  async sendMessage(jobId: string, body: string): Promise<JobMessage> {
    const res = await apiClient<JobMessage>(`/jobs/${jobId}/messages`, { method: 'POST', body: JSON.stringify({ body }) });
    return res.data;
  },
  async reportMessage(jobId: string, messageId: string, reason: ReportReason): Promise<void> {
    await apiClient(`/jobs/${jobId}/messages/${messageId}/report`, { method: 'POST', body: JSON.stringify({ reason }) });
  },
};

/** "updated 20 s ago" for the owner's pin on the partner page. */
export function freshness(updatedAt?: string | null, now = Date.now()): string | null {
  if (!updatedAt) return null;
  const s = Math.max(0, Math.round((now - new Date(updatedAt).getTime()) / 1000));
  return s < 60 ? `updated ${s} s ago` : `updated ${Math.round(s / 60)} min ago`;
}

/** Turn-by-turn in the partner's own maps app; no key, no embedded map. */
export const directionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`;

/** The owner page's arrival line: live (ADR-060) first, the offer-time figure as a fallback. */
export function arrivalText(live: { live_eta_min?: number | null; distance_km?: number | null } | undefined,
                            offerEtaMin: number | null): string | null {
  if (live && typeof live.live_eta_min === 'number') {
    if (live.live_eta_min === 0) return 'Arriving now';
    const km = typeof live.distance_km === 'number' ? ` · ${live.distance_km.toFixed(1)} km` : '';
    return `About ${live.live_eta_min} min${km}`;
  }
  return offerEtaMin != null ? `About ${offerEtaMin} min` : null;
}
