import { createContext, useContext } from 'react';
import type { PhotoCache } from './photo-cache';

export const PhotoCacheContext = createContext<PhotoCache | null>(null);

export function usePhotoCache() {
  return useContext(PhotoCacheContext);
}
