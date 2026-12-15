import React, { useLayoutEffect, useRef, useState } from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  title?: string;
}

export interface FluidSegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: 'pill' | 'rounded';
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  accentActive?: boolean;
  className?: string;
  buttonClassName?: string;
  labelClassName?: string;
  ariaLabel?: string;
}

/**
 * Refined concentric segmented control with smooth desktop sliding thumb.
 * Outer track radius − 2px padding = inner thumb radius:
 *   xs: rounded-ctl (8px) → rounded-chip (6px)
 *   sm/md: rounded-card (10px) → rounded-ctl (8px)
 */
export function FluidSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  variant = 'rounded',
  size = 'sm',
  fullWidth = false,
  accentActive = false,
  className = '',
  buttonClassName = '',
  labelClassName = '',
  ariaLabel
}: FluidSegmentedControlProps<T>): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement | null>>(new Map());
  const [pill, setPill] = useState<{ left: number; width: number }>({ left: 0, width: 0 });
  const optionsSignature = options.map((o) => `${o.id}:${o.label}`).join('|');

  useLayoutEffect(() => {
    const updatePill = () => {
      const target = btnRefs.current.get(value);
      if (!target) {
        setPill({ left: 0, width: 0 });
        return;
      }
      setPill({
        left: target.offsetLeft,
        width: target.offsetWidth
      });
    };

    updatePill();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updatePill);
    ro.observe(container);
    for (const el of btnRefs.current.values()) {
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [value, optionsSignature]);

  const outerRadius =
    variant === 'pill' ? 'rounded-full' : size === 'xs' ? 'rounded-ctl' : 'rounded-card';
  const innerRadius =
    variant === 'pill' ? 'rounded-full' : size === 'xs' ? 'rounded-chip' : 'rounded-ctl';
  const hasCustomPx = /\bpx-/.test(buttonClassName);
  const hasCustomText = /\btext-/.test(buttonClassName);
  const padClass = hasCustomPx
    ? ''
    : fullWidth
      ? 'px-1.5'
      : size === 'xs'
        ? 'px-2.5'
        : size === 'md'
          ? 'px-3.5'
          : 'px-3';
  const textClass = hasCustomText
    ? ''
    : size === 'xs'
      ? 'text-[12.5px]'
      : size === 'md'
        ? 'text-[13.5px]'
        : 'text-[13px]';
  const heightClass = size === 'xs' ? 'h-[28px]' : size === 'md' ? 'h-[32px]' : 'h-[30px]';
  const sizeClass = `${heightClass} ${padClass} ${textClass}`;
  const gapClass = fullWidth ? 'gap-1' : 'gap-1.5';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`wb-segmented relative p-[2px] ${outerRadius} flex items-center gap-0.5 ${
        fullWidth ? 'w-full' : 'shrink-0'
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className={`wb-segmented-pill-active absolute top-[2px] bottom-[2px] left-0 ${innerRadius} pointer-events-none transition-[transform,width,opacity] duration-200 ease-[var(--ease-standard)]`}
        style={{
          width: pill.width,
          transform: `translateX(${pill.left}px)`,
          opacity: pill.width > 0 ? 1 : 0
        }}
      />
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current.set(opt.id, el);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            title={opt.title}
            onClick={() => onChange(opt.id)}
            className={`relative z-10 cursor-pointer ${sizeClass} ${innerRadius} whitespace-nowrap flex items-center justify-center ${gapClass} transition-colors duration-150 ${
              fullWidth ? 'flex-1 min-w-0' : ''
            } ${active ? 'font-semibold' : 'font-medium'} ${buttonClassName}`}
            style={{
              color: active
                ? accentActive
                  ? 'var(--wb-seg-accent-text)'
                  : 'var(--wb-seg-active-text)'
                : 'var(--wb-text-secondary)'
            }}
          >
            {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
            <span className={`truncate ${labelClassName}`}>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
