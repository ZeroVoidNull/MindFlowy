import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Scale,
  Search,
  SlidersHorizontal
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  APP_LICENSE_INFO,
  FORMAT_SPEC_REFERENCES,
  LICENSE_TEXTS,
  OPEN_SOURCE_PACKAGES,
  type LicenseKey
} from '../../core/meta/openSourceLicenses';
import { useUIStore } from '../../store/useUIStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { SelectControl } from '../common/SelectControl';
import { useModalWindowContext } from '../common/ModalWindowContext';

export const LicensesModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const modalStack = useUIStore((s) => s.modalStack);
  const closeModal = useUIStore((s) => s.closeModal);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const openModal = useUIStore((s) => s.openModal);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'runtime' | 'toolchain'>('all');
  const [licenseFilter, setLicenseFilter] = useState<'all' | LicenseKey>('all');
  const [expandedPkg, setExpandedPkg] = useState<string | null>(null);
  const [expandedAppendix, setExpandedAppendix] = useState<LicenseKey | null>(null);

  const runtimeCount = useMemo(
    () => OPEN_SOURCE_PACKAGES.filter((p) => p.category === 'runtime').length,
    []
  );
  const toolchainCount = useMemo(
    () => OPEN_SOURCE_PACKAGES.filter((p) => p.category === 'toolchain').length,
    []
  );

  const filteredPackages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return OPEN_SOURCE_PACKAGES.filter((pkg) => {
      if (categoryFilter !== 'all' && pkg.category !== categoryFilter) return false;
      if (licenseFilter !== 'all' && pkg.licenseKey !== licenseFilter) return false;
      if (!q) return true;
      return (
        pkg.name.toLowerCase().includes(q) ||
        pkg.role.toLowerCase().includes(q) ||
        pkg.spdx.toLowerCase().includes(q) ||
        pkg.copyright.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, licenseFilter, query]);

  const { isStandaloneWindow } = useModalWindowContext();

  if (activeModal !== 'licenses') return null;

  const cameFromSettings = !isStandaloneWindow && modalStack[modalStack.length - 1] === 'settings';

  return (
    <ModalShell
      modalId="licenses"
      ariaLabel={t('licenses.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 600, height: 440 }}
      maxWidthClass="max-w-4xl"
      heightClass="max-h-[86vh]"
    >
      <ModalHeader
        icon={<Scale size={16} />}
        title={t('licenses.title')}
        subtitle={t('licenses.subtitle')}
        onClose={closeModal}
        closeAriaLabel={t('licenses.closeAria')}
        leading={
          cameFromSettings ? (
            <button
              onClick={closeModal}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1 shrink-0"
            >
              <ArrowLeft size={13} />
              <span>{t('common.backToSettings')}</span>
            </button>
          ) : undefined
        }
        actions={
          !cameFromSettings ? (
            <button
              onClick={() => openModal('settings')}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
            >
              <SlidersHorizontal size={13} />
              <span>{t('common.settings')}</span>
            </button>
          ) : undefined
        }
      />

      {/* Pinned Search & Filter Controls */}
      <div
        className="px-5 py-2.5 border-b wb-well flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="wb-input h-8 flex items-center gap-1.5 px-2.5 flex-1 min-w-[200px]">
          <Search size={14} style={{ color: 'var(--wb-text-muted)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation();
                setQuery('');
              }
            }}
            placeholder={t('licenses.searchPlaceholder')}
            className="wb-input-bare bg-transparent outline-none text-[12.5px] w-full"
            style={{ color: 'var(--wb-text)' }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <FluidSegmentedControl
            variant="rounded"
            size="xs"
            accentActive
            value={categoryFilter}
            onChange={(next) => setCategoryFilter(next as typeof categoryFilter)}
            options={[
              { id: 'all', label: t('licenses.sourceAll') },
              { id: 'runtime', label: t('licenses.sourceRuntime') },
              { id: 'toolchain', label: t('licenses.sourceToolchain') }
            ]}
          />

          <SelectControl
            value={licenseFilter}
            onChange={(val) => setLicenseFilter(val as 'all' | LicenseKey)}
            className="h-9 text-[13px] min-w-[136px]"
            ariaLabel={t('licenses.filterAria')}
            align="right"
            options={[
              { value: 'all', label: t('licenses.allLicenses') },
              { value: 'MIT', label: 'MIT' },
              { value: 'ISC', label: 'ISC' },
              { value: 'Apache-2.0', label: 'Apache-2.0' }
            ]}
          />
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* Summary Notice Card */}
        <div className="wb-card rounded-card p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
              <Scale size={15} style={{ color: 'var(--wb-accent)' }} />
              <span>{t('licenses.noticeTitle')}</span>
              <span
                className="text-[10.5px] font-mono px-1.5 py-[1px] rounded-chip"
                style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
              >
                {APP_LICENSE_INFO.name} · {APP_LICENSE_INFO.licenseTitle} ({APP_LICENSE_INFO.spdx})
              </span>
              <span className="text-[11px] font-mono font-normal" style={{ color: 'var(--wb-text-muted)' }}>
                {APP_LICENSE_INFO.copyright}
              </span>
            </div>
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('licenses.noticeBody')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-center">
            <div
              className="px-3 py-1.5 rounded-ctl border"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <div className="wb-num text-[15px] font-bold font-mono">{OPEN_SOURCE_PACKAGES.length}</div>
              <div className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('licenses.totalPkgs')}
              </div>
            </div>
            <div
              className="px-3 py-1.5 rounded-ctl border"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <div className="wb-num text-[15px] font-bold font-mono">{runtimeCount}</div>
              <div className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('licenses.runtimeDeps')}
              </div>
            </div>
            <div
              className="px-3 py-1.5 rounded-ctl border"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <div className="wb-num text-[15px] font-bold font-mono">{toolchainCount}</div>
              <div className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('licenses.toolchainDeps')}
              </div>
            </div>
          </div>
        </div>

        {/* Dependency Cards */}
        <div className="space-y-2">
          {filteredPackages.map((pkg) => {
            const isOpen = expandedPkg === pkg.name;
            const licEntry = LICENSE_TEXTS[pkg.licenseKey];
            return (
              <div key={pkg.name} className="wb-card rounded-card p-3.5 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-semibold font-mono">{pkg.name}</span>
                      <span
                        className="text-[10.5px] font-mono px-1.5 py-[1px] rounded-chip"
                        style={{
                          background: 'var(--wb-surface-muted)',
                          color: 'var(--wb-text-secondary)'
                        }}
                      >
                        v{pkg.version}
                      </span>
                      <span
                        className="text-[10.5px] font-mono font-semibold px-1.5 py-[1px] rounded-chip"
                        style={{
                          background: 'var(--wb-accent-soft)',
                          color: 'var(--wb-accent)'
                        }}
                      >
                        {pkg.spdx}
                      </span>
                      <span
                        className="text-[10.5px] px-1.5 py-[1px] rounded-chip border"
                        style={{
                          borderColor: 'var(--wb-border)',
                          color: 'var(--wb-text-muted)'
                        }}
                      >
                        {pkg.category === 'runtime'
                          ? t('licenses.tagRuntime')
                          : t('licenses.tagToolchain')}
                      </span>
                    </div>

                    <p className="text-[12.5px]" style={{ color: 'var(--wb-text-secondary)' }}>
                      {pkg.role}
                    </p>
                    {pkg.dualLicenseNote && (
                      <p className="text-[11.5px]" style={{ color: 'var(--wb-accent)' }}>
                        {pkg.dualLicenseNote}
                      </p>
                    )}
                    <p className="text-[11.5px] font-mono" style={{ color: 'var(--wb-text-muted)' }}>
                      {pkg.copyright}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={pkg.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[11.5px] font-medium flex items-center gap-1"
                    >
                      <span>{t('licenses.homepage')}</span>
                      <ExternalLink size={11} />
                    </a>
                    <button
                      onClick={() => setExpandedPkg(isOpen ? null : pkg.name)}
                      className="wb-btn h-7 px-2.5 rounded-ctl border text-[11.5px] font-medium flex items-center gap-1"
                      style={{
                        borderColor: isOpen ? 'var(--wb-accent)' : 'var(--wb-border)',
                        color: isOpen ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                      }}
                    >
                      <span>{t('licenses.viewText')}</span>
                      {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <pre
                    className="p-3 rounded-ctl border text-[11.5px] font-mono overflow-x-auto whitespace-pre-wrap leading-relaxed"
                    style={{
                      background: 'var(--wb-well)',
                      borderColor: 'var(--wb-border)',
                      color: 'var(--wb-text-secondary)'
                    }}
                  >
                    {licEntry.body}
                  </pre>
                )}
              </div>
            );
          })}

          {filteredPackages.length === 0 && (
            <div
              className="wb-card rounded-card p-8 text-center text-[12.5px]"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              {t('licenses.empty')}
            </div>
          )}
        </div>

        {/* Open Format & Specification References */}
        <div className="wb-card rounded-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <FileText size={15} style={{ color: 'var(--wb-accent)' }} />
            <h4 className="text-[14px] font-semibold">{t('licenses.specsTitle')}</h4>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {FORMAT_SPEC_REFERENCES.map((ref) => (
              <div
                key={ref.id}
                className="p-3 rounded-ctl border space-y-1"
                style={{
                  background: 'var(--wb-well)',
                  borderColor: 'var(--wb-border)'
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">{ref.name}</span>
                  <span
                    className="text-[10.5px] font-mono px-1.5 py-[1px] rounded-chip"
                    style={{ background: 'var(--wb-surface)', color: 'var(--wb-text-muted)' }}
                  >
                    {ref.specification}
                  </span>
                </div>
                <p className="text-[12px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
                  {ref.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* License Full-Text Appendix */}
        <div className="wb-card rounded-card p-4 space-y-2.5">
          <h4 className="text-[14px] font-semibold">{t('licenses.appendixTitle')}</h4>
          <div className="space-y-1.5">
            {(Object.keys(LICENSE_TEXTS) as LicenseKey[]).map((key) => {
              const entry = LICENSE_TEXTS[key];
              const isOpen = expandedAppendix === key;
              return (
                <div
                  key={key}
                  className="rounded-ctl border overflow-hidden"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <button
                    onClick={() => setExpandedAppendix(isOpen ? null : key)}
                    className="wb-btn w-full px-3.5 py-2.5 flex items-center justify-between text-left"
                    style={{ background: 'var(--wb-well)' }}
                  >
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-semibold flex items-center gap-2">
                        <span>{entry.title}</span>
                        <span
                          className="text-[10.5px] font-mono px-1.5 py-[1px] rounded-chip"
                          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                        >
                          {entry.spdxId}
                        </span>
                      </div>
                      <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                        {entry.summary}
                      </div>
                    </div>
                    {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  {isOpen && (
                    <pre
                      className="p-3.5 text-[11.5px] font-mono overflow-x-auto whitespace-pre-wrap leading-relaxed border-t"
                      style={{
                        borderColor: 'var(--wb-border)',
                        background: 'var(--wb-surface)',
                        color: 'var(--wb-text-secondary)'
                      }}
                    >
                      {entry.body}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <ModalFooter>
        <span className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
          {t('licenses.footerStats', {
            total: OPEN_SOURCE_PACKAGES.length,
            shown: filteredPackages.length
          })}
        </span>
        <div className="flex items-center gap-2">
          {cameFromSettings ? (
            <>
              <button
                onClick={closeModal}
                className="wb-secondary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
              >
                {t('common.backToSettings')}
              </button>
              <button
                onClick={closeAllModals}
                className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
              >
                {t('common.close')}
              </button>
            </>
          ) : (
            <button
              onClick={closeModal}
              className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
            >
              {t('common.close')}
            </button>
          )}
        </div>
      </ModalFooter>
    </ModalShell>
  );
};
