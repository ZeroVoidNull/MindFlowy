import React from 'react';

export interface SwitchControlProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
}

/**
 * Clean native macOS-proportioned toggle switch with crisp motion and zero glow.
 */
export const SwitchControl: React.FC<SwitchControlProps> = ({
  checked,
  onChange,
  ariaLabel,
  size = 'md'
}) => {
  const isSm = size === 'sm';
  const thumbSize = isSm ? 14 : 18;
  const travel = isSm ? 14 : 16;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`wb-switch ${isSm ? 'w-8 h-[18px]' : 'w-[38px] h-[22px]'}`}
      style={{
        background: checked ? 'var(--wb-accent)' : 'var(--wb-border-strong)',
        boxShadow: checked
          ? 'inset 0 0.5px 1px rgba(0, 0, 0, 0.14)'
          : 'inset 0 1px 2px rgba(0, 0, 0, 0.14)'
      }}
    >
      <span
        className="wb-switch-thumb block"
        style={{
          width: `${thumbSize}px`,
          height: `${thumbSize}px`,
          transform: `translateX(${checked ? travel : 0}px)`
        }}
      />
    </button>
  );
};
