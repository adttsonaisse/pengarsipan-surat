'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import type { UploadedFileAsset } from './batch-summary';

export type UploadModalContextValue = {
  isOpen: boolean;
  openUploadModal: () => void;
  closeUploadModal: () => void;
  uploadedQueue: UploadedFileAsset[];
  setUploadedQueue: Dispatch<SetStateAction<UploadedFileAsset[]>>;
  clearQueue: () => void;
  maxUploadSizeMb: number;
};

const UploadModalContext = createContext<UploadModalContextValue | null>(null);

export function UploadModalProvider({
  children,
  maxUploadSizeMb = 25,
}: {
  children: ReactNode;
  maxUploadSizeMb?: number;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [uploadedQueue, setUploadedQueue] = useState<UploadedFileAsset[]>([]);

  const openUploadModal = useCallback(() => {
    setIsOpen(true);
  }, []);

  const closeUploadModal = useCallback(() => {
    setIsOpen(false);
  }, []);

  const clearQueue = useCallback(() => {
    setUploadedQueue([]);
  }, []);

  const value = useMemo<UploadModalContextValue>(
    () => ({
      isOpen,
      openUploadModal,
      closeUploadModal,
      uploadedQueue,
      setUploadedQueue,
      clearQueue,
      maxUploadSizeMb,
    }),
    [
      isOpen,
      openUploadModal,
      closeUploadModal,
      uploadedQueue,
      clearQueue,
      maxUploadSizeMb,
    ]
  );

  return (
    <UploadModalContext.Provider value={value}>
      {children}
    </UploadModalContext.Provider>
  );
}

/**
 * Returns global upload modal triggers and the queued uploaded file assets for Phase 2 drawers.
 */
export function useUploadModal(): UploadModalContextValue {
  const context = useContext(UploadModalContext);
  if (!context) {
    throw new Error('useUploadModal must be used within an UploadModalProvider');
  }
  return context;
}
