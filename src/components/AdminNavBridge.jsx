import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

const AdminNavContext = createContext(null);

export function AdminNavProvider({ children }) {
  const [menuControl, setMenuControl] = useState(null);

  const registerMenuControl = useCallback((next) => {
    setMenuControl((prev) => {
      if (next === null && prev === null) return prev;
      if (
        prev &&
        next &&
        prev.open === next.open &&
        prev.alertCount === next.alertCount &&
        prev.activeLabel === next.activeLabel &&
        prev.toggle === next.toggle
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ menuControl, registerMenuControl }),
    [menuControl, registerMenuControl]
  );

  return <AdminNavContext.Provider value={value}>{children}</AdminNavContext.Provider>;
}

export function useAdminNavBridge() {
  return useContext(AdminNavContext);
}
