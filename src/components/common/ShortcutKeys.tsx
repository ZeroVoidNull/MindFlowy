import React from 'react';
import { parseShortcutTokens } from '../../hooks/useKeyboardShortcuts';

interface ShortcutKeysProps {
  spec: string;
  osPlatform: string;
  className?: string;
}

export const ShortcutKeys: React.FC<ShortcutKeysProps> = ({
  spec,
  osPlatform,
  className = ''
}) => {
  const tokens = parseShortcutTokens(spec, osPlatform);

  return (
    <span className={`inline-flex flex-wrap items-center justify-end gap-1 ${className}`}>
      {tokens.map((tok, idx) => {
        if (tok.kind === 'key') {
          return (
            <kbd key={idx} className="wb-kbd-cap">
              {tok.label}
            </kbd>
          );
        }
        if (tok.kind === 'sep') {
          return (
            <span
              key={idx}
              className="text-[11px] px-0.5 select-none"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              {tok.label}
            </span>
          );
        }
        return (
          <span
            key={idx}
            className="text-[11.5px] leading-snug"
            style={{ color: 'var(--wb-text-secondary)' }}
          >
            {tok.label}
          </span>
        );
      })}
    </span>
  );
};
