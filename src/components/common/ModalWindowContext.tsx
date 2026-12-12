import React, { createContext, useContext } from 'react';
import type { ActiveModalKind } from '../../store/useUIStore';

export interface ModalWindowContextValue {
  isStandaloneWindow: boolean;
  standaloneModalKind: ActiveModalKind | null;
  requestClose: () => void;
}

const DEFAULT_VALUE: ModalWindowContextValue = {
  isStandaloneWindow: false,
  standaloneModalKind: null,
  requestClose: () => {}
};

export const ModalWindowContext = createContext<ModalWindowContextValue>(DEFAULT_VALUE);

export function useModalWindowContext(): ModalWindowContextValue {
  return useContext(ModalWindowContext);
}
