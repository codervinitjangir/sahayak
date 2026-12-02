import axios from "axios";
import { API_BASE_URL } from "../../constants";
import { useAuthStore } from "../../store/authStore";

// ─── Axios instance ───────────────────────────────────────────────────────────
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

// ─── Auth token interceptor ───────────────────────────────────────────────────
// Reads the token out of the auth store on every request rather than capturing it
// once at module load: Supabase rotates the access token on refresh, and a header
// baked in at startup would start 401ing partway through a shift.
//
// `getState()` rather than the `useAuthStore` hook — this is not a component, and
// a hook call here would throw.
apiClient.interceptors.request.use((config) => {
  const { token, activeProfile } = useAuthStore.getState();
  // Which of this login's profiles acts (ADR-034). The backend only honours it
  // among profiles the token already owns.
  config.headers["X-Sahayak-Profile"] = activeProfile;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (__DEV__) (config as { _t0?: number })._t0 = Date.now();
  return config;
});

/** Dev only: name any request slower than this, so slow screens point at a cause. */
const SLOW_MS = 1500;
function logSlow(config: unknown, status: number | string) {
  if (!__DEV__) return;
  const c = config as { _t0?: number; method?: string; url?: string } | undefined;
  if (!c?._t0) return;
  const ms = Date.now() - c._t0;
  if (ms >= SLOW_MS) console.warn(`[API slow] ${c.method?.toUpperCase()} ${c.url} ${status} ${ms}ms`);
}

// ─── Response envelope unwrapping ─────────────────────────────────────────────
// The backend wraps every success as `{ data: ..., meta: { request_id } }`.
// Axios puts the HTTP body on `res.data`, so without this step each call site
// receives the envelope where it expects the payload. That failure is silent:
// the generics below are asserted, not validated, so TypeScript stays quiet and
// every field read comes back undefined at runtime. Unwrapped once here, at the
// contract boundary, so the call sites in jobs.ts stay as they are.
apiClient.interceptors.response.use(
  (res) => {
    logSlow(res.config, res.status);
    const body: unknown = res.data;
    // Guarded rather than unconditional: anything that is not an envelope
    // (a proxy error page, a third-party endpoint) passes through untouched
    // instead of being turned into undefined.
    if (
      body !== null &&
      typeof body === "object" &&
      "data" in body &&
      "meta" in body
    ) {
      res.data = (body as { data: unknown }).data;
    }
    return res;
  },
  (error) => {
    // Failures use a different envelope — `{ error: { code, message },
    // request_id }` — so they are left intact for the caller to read.
    logSlow(error?.config, error?.response?.status ?? "network");
    const isSilent = Boolean((error?.config as { silent?: boolean } | undefined)?.silent);

    if (__DEV__ && !isSilent) {
      if (error?.response) {
        console.warn("[API Error]", error.response.status, error.response.data);
      } else {
        console.warn("[API Network Error]", error.message ?? "Backend unreachable at " + API_BASE_URL);
      }
    }
    // axios's own message ("Request failed with status code 409") is useless
    // to a user. Replace it with the server's reason, or a plain network
    // message, so every `err.message` shown in a dialog says why.
    if (error && typeof error === "object") {
      const serverMsg = error.response?.data?.error?.message;
      if (typeof serverMsg === "string" && serverMsg.trim()) {
        error.message = serverMsg;
      } else if (!error.response) {
        error.message = "Could not reach Sahayak. Check your connection and try again.";
      } else {
        error.message = `Something went wrong on our side (error ${error.response.status}). Please try again.`;
      }
    }
    return Promise.reject(error);
  }
);
