import { useEffect, useState } from 'react';
import {
  getBackendStatus,
  getDatabaseSnapshot,
  initDataService,
  subscribeToDataChanges,
} from '../services/dataService';
import {
  getAuthState,
  initSupabaseAuth,
  subscribeToAuthChanges,
} from '../services/authService';

/**
 * Reactive subscription hook syncing with dataService and authService
 * across local storage, cross-tab sync, and live Supabase Realtime.
 */
export function useMarkazState() {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    initSupabaseAuth();
    void initDataService();
    const bump = () => setTick((t) => t + 1);
    const unsubData = subscribeToDataChanges(bump);
    const unsubAuth = subscribeToAuthChanges(bump);
    return () => {
      unsubData();
      unsubAuth();
    };
  }, []);

  const db = getDatabaseSnapshot();
  const auth = getAuthState();
  const backend = getBackendStatus();

  return {
    db,
    auth,
    backend,
    settings: db.app_settings,
    tick,
  };
}
