import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { isDetachableModal, type DetachableModalKind } from './core/ui/panelLayout';
import type { ModalKind, SettingsSectionId } from './store/useUIStore';
import { ModalWindowApp } from './window/ModalWindowApp';
import './styles/globals.css';

function renderRoot(): React.ReactNode {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('window') === 'modal') {
      const modalParam = (params.get('modal') || '') as ModalKind;
      if (isDetachableModal(modalParam)) {
        const section = (params.get('section') || undefined) as SettingsSectionId | undefined;
        return <ModalWindowApp modalKind={modalParam as DetachableModalKind} initialSection={section} />;
      }
    }
  }
  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{renderRoot()}</React.StrictMode>
);
