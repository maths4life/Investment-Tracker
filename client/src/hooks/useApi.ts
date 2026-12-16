import { useEffect, useState, useCallback, useRef } from 'react';

interface UseApiOptions<T> {
  immediate?: boolean;
  initialData?: T;
}

export function useApi<T>(
  fn: () => Promise<T>,
  options: UseApiOptions<T> = {}
) {
  const { immediate = true, initialData } = options;
  const [data, setData] = useState<T | undefined>(initialData);
  const [loading, setLoading] = useState(immediate);
  const [error, setError] = useState<string | null>(null);

  const fnRef = useRef(fn);
  fnRef.current = fn;
  const requestIdRef = useRef(0);

  const run = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fnRef.current();
      if (reqId === requestIdRef.current) {
        setData(result);
      }
    } catch (e: unknown) {
      if (reqId === requestIdRef.current) {
        setError(e instanceof Error ? e.message : 'Unknown error');
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (immediate) {
      void run();
    }
  }, [immediate, fn, run]);

  return { data, loading, error, refetch: run, setData };
}
