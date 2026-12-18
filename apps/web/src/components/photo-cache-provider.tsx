import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { PhotoCache } from '@/attachments/photo-cache';

import { PhotoCacheContext } from '@/attachments/photo-cache-context';

export function PhotoCacheProvider({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new PhotoCache());
  useEffect(() => () => cache.clear(), [cache]);
  return (
    <PhotoCacheContext.Provider value={cache}>
      {children}
    </PhotoCacheContext.Provider>
  );
}
