import { QueryClient, useMutation, useQuery, type QueryKey } from "@tanstack/react-query";
import { toast } from "../components/Toaster";

/**
 * Data always comes fresh from the main process. After any save, main broadcasts
 * "data changed" and every query refetches, so no screen shows stale stock (rule 6).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 0, refetchOnWindowFocus: true, retry: false },
    mutations: { retry: false },
  },
});

window.api.on.dataChanged(() => void queryClient.invalidateQueries());

export const useApi = <T>(key: QueryKey, fn: () => Promise<T>) => useQuery({ queryKey: key, queryFn: fn });

/** A save action: shows the error as a red toast; `done` gets the result. */
export function useSave<I, O>(fn: (input: I) => Promise<O>, done?: (out: O) => void) {
  return useMutation({
    mutationFn: fn,
    onSuccess: (out) => done?.(out),
    onError: (e: Error) => toast(e.message, true),
  });
}

/** The field the main process complained about, if any (for aria-invalid). */
export const errorField = (e: unknown): string | undefined => (e as { field?: string } | null)?.field;
