import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  description?: string;
}

export interface SelectControlProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  title?: string;
  id?: string;
  menuMinWidth?: number;
  align?: 'left' | 'right';
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export const SelectControl: React.FC<SelectControlProps> = ({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  className = '',
  style,
  ariaLabel,
  title,
  id,
  menuMinWidth,
  align = 'left'
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const typeaheadRef = useRef<{ buffer: string; timer: ReturnType<typeof setTimeout> | null }>({
    buffer: '',
    timer: null
  });

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const gap = 5;

    const minW = Math.max(rect.width, menuMinWidth ?? 0);
    const width = Math.min(Math.max(minW, 132), vw - margin * 2);

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const preferredMax = 280;
    const placement: 'bottom' | 'top' =
      spaceBelow >= 160 || spaceBelow >= spaceAbove ? 'bottom' : 'top';
    const availHeight = placement === 'bottom' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(100, Math.min(preferredMax, Math.floor(availHeight)));

    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > vw - margin) left = vw - margin - width;
    if (left < margin) left = margin;

    const top = placement === 'bottom' ? rect.bottom + gap : rect.top - gap;
    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(width),
      maxHeight,
      placement
    });
  }, [align, menuMinWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const curIdx = options.findIndex((o) => o.value === value && !o.disabled);
    const firstEnabled = options.findIndex((o) => !o.disabled);
    setHighlightedIdx(curIdx >= 0 ? curIdx : firstEnabled);
  }, [open, options, updatePosition, value]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => updatePosition();
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    const onWindowBlur = () => setOpen(false);

    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || highlightedIdx < 0) return;
    const btn = optionRefs.current[highlightedIdx];
    btn?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIdx, open]);

  useEffect(() => {
    return () => {
      if (typeaheadRef.current.timer) {
        clearTimeout(typeaheadRef.current.timer);
      }
    };
  }, []);

  const moveHighlight = useCallback(
    (delta: 1 | -1) => {
      if (options.length === 0) return;
      let idx = highlightedIdx;
      for (let step = 0; step < options.length; step++) {
        idx = (idx + delta + options.length) % options.length;
        if (!options[idx].disabled) {
          setHighlightedIdx(idx);
          return;
        }
      }
    },
    [highlightedIdx, options]
  );

  const selectIndex = useCallback(
    (idx: number) => {
      const opt = options[idx];
      if (!opt || opt.disabled) return;
      if (opt.value !== value) {
        onChange(opt.value);
      }
      setOpen(false);
      triggerRef.current?.focus();
    },
    [onChange, options, value]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (!open) {
        setOpen(true);
      } else {
        moveHighlight(1);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (!open) {
        setOpen(true);
      } else {
        moveHighlight(-1);
      }
      return;
    }
    if (e.key === 'Home' && open) {
      e.preventDefault();
      e.stopPropagation();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setHighlightedIdx(first);
      return;
    }
    if (e.key === 'End' && open) {
      e.preventDefault();
      e.stopPropagation();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i].disabled) {
          setHighlightedIdx(i);
          break;
        }
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (!open) {
        setOpen(true);
      } else if (highlightedIdx >= 0) {
        selectIndex(highlightedIdx);
      }
      return;
    }
    if (e.key === 'Tab' && open) {
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.stopPropagation();
      const ta = typeaheadRef.current;
      if (ta.timer) clearTimeout(ta.timer);
      ta.buffer = (ta.buffer + e.key).toLowerCase();
      ta.timer = setTimeout(() => {
        ta.buffer = '';
      }, 650);
      const matched = options.findIndex(
        (o) => !o.disabled && o.label.toLowerCase().includes(ta.buffer)
      );
      if (matched >= 0) {
        if (open) {
          setHighlightedIdx(matched);
        } else {
          onChange(options[matched].value);
        }
      }
    }
  };

  const portalRoot =
    typeof document !== 'undefined'
      ? document.getElementById('mindflowy-app') || document.body
      : null;

  // Group options preserving declaration order
  const renderedEntries = useMemo(() => {
    const out: Array<
      | { kind: 'group'; label: string }
      | { kind: 'option'; option: SelectOption; index: number }
    > = [];
    let lastGroup: string | undefined;
    options.forEach((opt, idx) => {
      if (opt.group && opt.group !== lastGroup) {
        out.push({ kind: 'group', label: opt.group });
        lastGroup = opt.group;
      }
      out.push({ kind: 'option', option: opt, index: idx });
    });
    return out;
  }, [options]);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        title={title || selectedOption?.label}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        onKeyDown={handleKeyDown}
        className={`wb-select-trigger inline-flex items-center justify-between gap-2 text-left rounded-ctl select-none disabled:opacity-45 disabled:cursor-not-allowed ${
          open ? 'wb-select-trigger-open' : ''
        } ${className}`}
        style={style}
      >
        <span
          className="truncate flex-1 min-w-0"
          style={{
            color: selectedOption ? undefined : 'var(--wb-text-muted)'
          }}
        >
          {selectedOption ? selectedOption.label : placeholder || ''}
        </span>
        <ChevronDown
          size={13.5}
          className={`shrink-0 opacity-65 transition-transform duration-150 ${
            open ? 'rotate-180 opacity-90' : ''
          }`}
        />
      </button>

      {open &&
        portalRoot &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            className="fixed rounded-panel p-1.5 wb-acrylic-menu z-[90] mf-animate-in overflow-y-auto"
            style={{
              top: coords.placement === 'bottom' ? coords.top : undefined,
              bottom:
                coords.placement === 'top' ? Math.max(8, window.innerHeight - coords.top) : undefined,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight
            }}
            onMouseDown={(e) => {
              // Keep focus on trigger so keyboard nav stays uninterrupted
              e.preventDefault();
            }}
          >
            <div className="space-y-0.5">
              {renderedEntries.map((entry) => {
                if (entry.kind === 'group') {
                  return (
                    <div
                      key={`grp:${entry.label}`}
                      className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider select-none"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {entry.label}
                    </div>
                  );
                }
                const { option, index } = entry;
                const isSelected = option.value === value;
                const isHighlighted = index === highlightedIdx;
                return (
                  <button
                    key={`${index}:${option.value}`}
                    ref={(el) => {
                      optionRefs.current[index] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={option.disabled}
                    onMouseEnter={() => {
                      if (!option.disabled) setHighlightedIdx(index);
                    }}
                    onClick={() => selectIndex(index)}
                    className="w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between gap-2 text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    style={{
                      background: isSelected
                        ? 'var(--wb-accent-soft)'
                        : isHighlighted
                          ? 'var(--wb-surface-hover)'
                          : 'transparent',
                      color: isSelected ? 'var(--wb-accent)' : 'var(--wb-text)',
                      fontWeight: isSelected ? 600 : 400
                    }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{option.label}</span>
                      {option.description && (
                        <span
                          className="block text-[11px] font-normal truncate mt-0.5"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          {option.description}
                        </span>
                      )}
                    </span>
                    {isSelected && <Check size={13.5} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>,
          portalRoot
        )}
    </>
  );
};
