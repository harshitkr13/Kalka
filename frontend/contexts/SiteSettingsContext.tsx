'use client';

import React, { createContext, useContext } from 'react';
import type { PublicSettingsData } from '@/lib/api/publicContent';

const SiteSettingsContext = createContext<PublicSettingsData | null>(null);

export const SiteSettingsProvider: React.FC<{
  settings: PublicSettingsData | null;
  children: React.ReactNode;
}> = ({ settings, children }) => {
  return (
    <SiteSettingsContext.Provider value={settings}>
      {children}
    </SiteSettingsContext.Provider>
  );
};

export function useSiteSettings(): PublicSettingsData | null {
  return useContext(SiteSettingsContext);
}
