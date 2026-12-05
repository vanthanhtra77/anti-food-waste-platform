import { useEffect, useState } from 'react';
import { getClockSkewMs, getServerNowMs, subscribeClockSkew } from '../utils/format';

/**
 * Provides a server-synchronized live timestamp (ms) that updates every second.
 * Uses X-Server-Time / X-Server-Timestamp skew offset to prevent device-clock cheating.
 */
export function useServerClock(intervalMs = 1000) {
  const [nowMs, setNowMs] = useState(() => getServerNowMs());
  const [skewMs, setSkewMs] = useState(() => getClockSkewMs());

  useEffect(() => {
    const unsub = subscribeClockSkew((newSkew) => {
      setSkewMs(newSkew);
      setNowMs(getServerNowMs());
    });
    const timer = setInterval(() => {
      setNowMs(getServerNowMs());
    }, intervalMs);

    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [intervalMs]);

  return { nowMs, skewMs };
}
