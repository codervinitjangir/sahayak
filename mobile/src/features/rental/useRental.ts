import { useQuery } from "@tanstack/react-query";
import { rentalsApi } from "../../services/api/rentals";

export const RENTAL_KEYS = { active: ["rentals", "active"] as const, list: ["rentals", "list"] as const };

/** GET /rentals/active. Off (404 RENTALS_DISABLED) and failed are told apart by the caller. */
export function useActiveRental(enabled = true) {
  return useQuery({ queryKey: RENTAL_KEYS.active, queryFn: rentalsApi.active, retry: false, refetchInterval: 60_000, enabled });
}
