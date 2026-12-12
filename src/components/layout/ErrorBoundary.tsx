import React from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import { t } from '../../core/i18n';
import { exportToFreeMindMM } from '../../core/io/freemindIO';
import { createEmptyWorkbook } from '../../core/model/factory';
import { triggerBrowserDownload } from '../../platform/browserLocalAdapter';
import { useWorkbookStore } from '../../store/useWorkbookStore';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error)
    };
  }

  private handleBackupDownload = () => {
    try {
      const s = useWorkbookStore.getState();
      const xml = exportToFreeMindMM(s.workbook, { includeHook: true });
      triggerBrowserDownload(
        `${s.docTitle || t('defaults.emergencyBackup')}.mm`,
        xml,
        'application/xml;charset=utf-8'
      );
    } catch {
      // ignore
    }
  };

  private handleReset = () => {
    try {
      useWorkbookStore
        .getState()
        .loadWorkbook(createEmptyWorkbook(t('defaults.centralTopic')), t('defaults.untitledMap'));
    } catch {
      // ignore
    }
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="h-screen w-screen flex items-center justify-center p-6"
        style={{ background: 'var(--wb-bg)', color: 'var(--wb-text)' }}
      >
        <div
          className="wb-glass-strong max-w-md w-full rounded-modal p-5 space-y-4"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              size={19}
              className="shrink-0 mt-0.5"
              style={{ color: 'var(--wb-warning)' }}
            />
            <div>
              <h2 className="text-[15px] font-semibold">{t('errorBoundary.title')}</h2>
              <p className="text-[13px] mt-0.5" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('errorBoundary.desc')}
              </p>
            </div>
          </div>

          <pre
            className="p-3 rounded-card border text-xs font-mono overflow-x-auto"
            style={{
              background: 'var(--wb-surface-muted)',
              borderColor: 'var(--wb-border)',
              color: 'var(--wb-warning)'
            }}
          >
            {this.state.errorMessage || t('errorBoundary.unknown')}
          </pre>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={this.handleBackupDownload}
              className="wb-secondary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
            >
              <Download size={14} />
              <span>{t('errorBoundary.backupBtn')}</span>
            </button>
            <button
              onClick={this.handleReset}
              className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-semibold flex items-center gap-1.5"
            >
              <RotateCcw size={14} />
              <span>{t('errorBoundary.resetBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
