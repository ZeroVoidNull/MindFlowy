import React, { createContext, useContext, useMemo } from 'react';
import { Minus, Square, X } from 'lucide-react';
import {
  FLOATING_MODAL_SIZE_STORAGE_PREFIX,
  type ModalSizeKey
} from '../../core/ui/panelLayout';
import { useDraggableResizable, type ResizeDirection } from '../../hooks/useDraggableResizable';
import { useUIStore } from '../../store/useUIStore';
import { useModalWindowContext } from './ModalWindowContext';

const MODAL_RESIZE_HANDLES: Array<{ dir: ResizeDirection; className: string }> = [
  { dir: 'n', className: 'top-0 left-3.5 right-3.5 h-[6px] cursor-ns-resize' },
  { dir: 's', className: 'bottom-0 left-3.5 right-3.5 h-[6px] cursor-ns-resize' },
  { dir: 'e', className: 'right-0 top-3.5 bottom-3.5 w-[6px] cursor-ew-resize' },
  { dir: 'w', className: 'left-0 top-3.5 bottom-3.5 w-[6px] cursor-ew-resize' },
  { dir: 'nw', className: 'top-0 left-0 w-3.5 h-3.5 cursor-nwse-resize' },
  { dir: 'ne', className: 'top-0 right-0 w-3.5 h-3.5 cursor-nesw-resize' },
  { dir: 'sw', className: 'bottom-0 left-0 w-3.5 h-3.5 cursor-nesw-resize' },
  { dir: 'se', className: 'bottom-0 right-0 w-4 h-4 cursor-nwse-resize' }
];

interface ModalDragBridge {
  draggable: boolean;
  isStandaloneWindow: boolean;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  onDoubleClick?: (e: React.MouseEvent<HTMLElement>) => void;
}

const ModalDragContext = createContext<ModalDragBridge>({
  draggable: false,
  isStandaloneWindow: false
});

export function useModalDragHandleProps(): {
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  onDoubleClick?: (e: React.MouseEvent<HTMLElement>) => void;
  className: string;
} {
  const ctx = useContext(ModalDragContext);
  if (ctx.isStandaloneWindow) {
    return { className: 'drag-region' };
  }
  if (!ctx.draggable) {
    return { className: '' };
  }
  return {
    onPointerDown: ctx.onPointerDown,
    onDoubleClick: ctx.onDoubleClick,
    className: 'mf-modal-drag-header select-none'
  };
}

export interface ModalShellProps {
  ariaLabel: string;
  modalId?: ModalSizeKey;
  onClose?: () => void;
  closeOnBackdrop?: boolean;
  draggable?: boolean;
  resizable?: boolean;
  defaultSize?: { width: number; height?: number };
  minSize?: { width: number; height: number };
  maxWidthClass?: string;
  heightClass?: string;
  alignTop?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Unified commercial desktop modal container:
 * - In Web / in-app mode: centered translucent glass modal with header drag-to-move
 *   and optional 8-direction edge/corner resizing + size persistence.
 * - In Electron standalone window mode: full-bleed OS window with native drag region
 *   and platform-native window controls.
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  ariaLabel,
  modalId,
  onClose,
  closeOnBackdrop = true,
  draggable = true,
  resizable = false,
  defaultSize,
  minSize,
  maxWidthClass = 'max-w-2xl',
  heightClass = '',
  alignTop = false,
  className = '',
  children
}) => {
  const { isStandaloneWindow } = useModalWindowContext();

  const bounds = useMemo(
    () => ({
      minWidth: minSize?.width ?? 360,
      minHeight: minSize?.height ?? 240,
      margin: 12,
      minVisibleHeaderPx: 48
    }),
    [minSize?.width, minSize?.height]
  );

  const storageKey =
    resizable && modalId ? `${FLOATING_MODAL_SIZE_STORAGE_PREFIX}${modalId}` : undefined;

  const {
    elementRef,
    isPositioned,
    isInteracting,
    hasExplicitSize,
    rect,
    storedSize,
    justInteractedRef,
    startDrag,
    startResize,
    handleHeaderDoubleClick
  } = useDraggableResizable({
    enabled: !isStandaloneWindow,
    draggable,
    resizable,
    storageKey,
    bounds,
    defaultSize
  });

  const dragBridge = useMemo<ModalDragBridge>(
    () => ({
      draggable: !isStandaloneWindow && draggable,
      isStandaloneWindow,
      onPointerDown: startDrag,
      onDoubleClick: handleHeaderDoubleClick
    }),
    [isStandaloneWindow, draggable, startDrag, handleHeaderDoubleClick]
  );

  if (isStandaloneWindow) {
    return (
      <ModalDragContext.Provider value={dragBridge}>
        <div
          role="dialog"
          aria-modal="false"
          aria-label={ariaLabel}
          className={`fixed inset-0 flex flex-col overflow-hidden ${className}`}
          style={{ background: 'var(--wb-bg)', color: 'var(--wb-text)' }}
        >
          {children}
        </div>
      </ModalDragContext.Provider>
    );
  }

  const dialogStyle: React.CSSProperties = {};
  let appliedExplicitWidth = false;
  let appliedExplicitHeight = false;

  if (isPositioned && rect) {
    dialogStyle.position = 'fixed';
    dialogStyle.left = `${rect.x}px`;
    dialogStyle.top = `${rect.y}px`;
    dialogStyle.width = `${rect.width}px`;
    dialogStyle.maxWidth = 'none';
    appliedExplicitWidth = true;
    if (resizable || hasExplicitSize) {
      dialogStyle.height = `${rect.height}px`;
      dialogStyle.maxHeight = 'none';
      appliedExplicitHeight = true;
    }
  } else if (resizable && storedSize) {
    const maxW = typeof window !== 'undefined' ? window.innerWidth - 24 : 1200;
    const maxH = typeof window !== 'undefined' ? window.innerHeight - 24 : 760;
    dialogStyle.width = `${Math.max(bounds.minWidth, Math.min(maxW, storedSize.width))}px`;
    dialogStyle.height = `${Math.max(bounds.minHeight, Math.min(maxH, storedSize.height))}px`;
    dialogStyle.maxWidth = 'none';
    dialogStyle.maxHeight = 'none';
    appliedExplicitWidth = true;
    appliedExplicitHeight = true;
  }

  return (
    <ModalDragContext.Provider value={dragBridge}>
      <div
        className={`fixed inset-0 z-50 flex justify-center p-4 wb-modal-backdrop ${
          alignTop ? 'items-start pt-[11vh]' : 'items-center'
        }`}
        onClick={() => {
          if (justInteractedRef.current) return;
          if (closeOnBackdrop && onClose) onClose();
        }}
      >
        <div
          ref={elementRef}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          data-resizing={isInteracting ? 'true' : 'false'}
          onClick={(e) => e.stopPropagation()}
          style={dialogStyle}
          className={`${isPositioned ? 'fixed' : 'relative'} wb-glass-strong rounded-modal ${
            appliedExplicitWidth ? '' : `w-full ${maxWidthClass}`
          } ${appliedExplicitHeight ? '' : heightClass} flex flex-col overflow-hidden ${
            isPositioned ? '' : 'mf-animate-in'
          } ${className}`}
        >
          {children}

          {resizable &&
            MODAL_RESIZE_HANDLES.map((h) => (
              <div
                key={h.dir}
                onPointerDown={(e) => startResize(h.dir, e)}
                className={`absolute z-30 touch-none ${h.className}`}
              />
            ))}

          {resizable && (
            <svg
              width="11"
              height="11"
              viewBox="0 0 11 11"
              className="mf-modal-resize-corner-cue absolute right-1.5 bottom-1.5 z-20"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              <path
                d="M10 3.5L3.5 10M10 7L7 10"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>
      </div>
    </ModalDragContext.Provider>
  );
};

export interface ModalHeaderProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  onClose?: () => void;
  closeAriaLabel?: string;
}

/**
 * Refined native-style modal header:
 * - In in-app modals: serves as the drag handle (double-click to re-center, Alt+double-click to reset size).
 * - In Electron standalone windows: serves as the native OS title bar (.drag-region) with platform controls.
 */
export const ModalHeader: React.FC<ModalHeaderProps> = ({
  icon,
  title,
  subtitle,
  leading,
  actions,
  onClose,
  closeAriaLabel = 'Close'
}) => {
  const drag = useContext(ModalDragContext);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const platformKind = useUIStore((s) => s.platformKind);
  const isFullScreen = useUIStore((s) => s.isFullScreen);
  const isMaximized = useUIStore((s) => s.isMaximized);

  const isMacStandalone = drag.isStandaloneWindow && platformKind === 'electron' && osPlatform === 'darwin';
  const showMacTrafficLightInset = isMacStandalone && !isFullScreen;
  const isWinLinuxStandalone =
    drag.isStandaloneWindow && platformKind === 'electron' && osPlatform !== 'darwin';

  return (
    <div
      onPointerDown={!drag.isStandaloneWindow && drag.draggable ? drag.onPointerDown : undefined}
      onDoubleClick={!drag.isStandaloneWindow && drag.draggable ? drag.onDoubleClick : undefined}
      className={`flex items-center justify-between gap-3 border-b shrink-0 transition-[padding-left] duration-150 ${
        drag.isStandaloneWindow
          ? `h-[52px] drag-region wb-glass-bar ${
              showMacTrafficLightInset ? 'pl-[88px] pr-4' : isWinLinuxStandalone ? 'pl-4 pr-3' : 'pl-4 pr-4'
            }`
          : `py-3.5 px-5 ${drag.draggable ? 'mf-modal-drag-header select-none' : ''}`
      }`}
      style={{ borderColor: 'var(--wb-border)' }}
    >
      <div className="flex items-center gap-2 min-w-0">
        {leading && <div className="no-drag flex items-center shrink-0">{leading}</div>}
        {icon && (
          <span className="shrink-0 flex items-center" style={{ color: 'var(--wb-text-secondary)' }}>
            {icon}
          </span>
        )}
        {drag.isStandaloneWindow ? (
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-[14px] font-semibold leading-none truncate shrink-0 flex items-center gap-2">
              {title}
            </h3>
            {subtitle && (
              <>
                <span
                  className="hidden sm:inline-block h-3.5 w-px shrink-0"
                  style={{ background: 'var(--wb-border-strong)' }}
                  aria-hidden="true"
                />
                <p
                  className="hidden sm:block text-[12px] leading-none truncate min-w-0"
                  style={{ color: 'var(--wb-text-muted)' }}
                  title={typeof subtitle === 'string' ? subtitle : undefined}
                >
                  {subtitle}
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="min-w-0">
            <h3 className="text-[15.5px] font-semibold leading-snug truncate flex items-center gap-2">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[12.5px] truncate mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="no-drag flex items-center gap-1.5 shrink-0">
        {actions}
        {isWinLinuxStandalone ? (
          <div className="flex items-center gap-0.5 ml-1">
            <button
              type="button"
              onClick={() => void window.electronAPI?.windowMinimize()}
              className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{ color: 'var(--wb-text-secondary)' }}
              aria-label="Minimize"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => void window.electronAPI?.windowMaximizeToggle()}
              className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{ color: 'var(--wb-text-secondary)' }}
              aria-label={isMaximized ? 'Restore' : 'Maximize'}
            >
              <Square size={12} />
            </button>
            <button
              type="button"
              onClick={() => void window.electronAPI?.windowClose()}
              className="wb-win-close-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0 transition-colors"
              aria-label={closeAriaLabel}
            >
              <X size={15} />
            </button>
          </div>
        ) : (
          !isMacStandalone &&
          onClose && (
            <button
              type="button"
              onClick={onClose}
              className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{ color: 'var(--wb-text-secondary)' }}
              aria-label={closeAriaLabel}
            >
              <X size={17} />
            </button>
          )
        )}
      </div>
    </div>
  );
};

export interface ModalFooterProps {
  children: React.ReactNode;
  className?: string;
}

export const ModalFooter: React.FC<ModalFooterProps> = ({ children, className = '' }) => (
  <div
    className={`px-5 py-3.5 border-t wb-well flex items-center justify-between gap-2 shrink-0 ${className}`}
    style={{ borderColor: 'var(--wb-border)' }}
  >
    {children}
  </div>
);
