import { useState, useEffect, useCallback, useRef } from "react";

const POLL_INTERVAL = 5 * 60 * 1000;
const EMPTY_VERIF = { snapshot: { ourAction: 0, waitingOnCustomer: 0, closed: 0 }, sla: { onTrack: 0, atRisk: 0, breached: 0, compliance: 0 }, team: [], backlog: { under1: 0, d1to3: 0, d3to7: 0, over7: 0 }, volume: { today: { created: 0, closed: 0 }, week: { created: 0, closed: 0 }, month: { created: 0, closed: 0 } }, weeklyTrend: [], actionRequired: [], approachingSLA: [] };

export default function useData() {
  const [beacon, setBeacon] = useState(null);
  const [verif, setVerif] = useState(EMPTY_VERIF);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const isMounted = useRef(true);

  const fetchData = useCallback(async (isInitial = false, bust = false) => {
    if (isInitial) setLoading(true);
    setError(null);

    try {
      const qs = bust ? "?bust=true" : "";
      const beaconRes = await fetch(`/api/beacon${qs}`);
      if (!beaconRes.ok) throw new Error(`Beacon API: ${beaconRes.status}`);
      const beaconData = await beaconRes.json();

      if (isMounted.current) {
        setBeacon(beaconData);
        setVerif(EMPTY_VERIF);
        setLastUpdated(new Date());
      }
    } catch (err) {
      console.error("Data fetch error:", err);
      if (isMounted.current) {
        setError(err.message);
      }
    } finally {
      if (isMounted.current && isInitial) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMounted.current = true;
    fetchData(true);
    const interval = setInterval(() => fetchData(false), POLL_INTERVAL);
    return () => {
      isMounted.current = false;
      clearInterval(interval);
    };
  }, [fetchData]);

  const retry = useCallback(() => fetchData(true), [fetchData]);
  const forceRefresh = useCallback(() => fetchData(false, true), [fetchData]);

  return { beacon, verif, loading, error, lastUpdated, retry, forceRefresh };
}
