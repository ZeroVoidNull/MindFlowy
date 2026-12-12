import React from 'react';

export type BrandLogoVariant = 'dark' | 'light';

export interface BrandLogoProps {
  size?: number;
  /** 'dark' = carbon black tile (#0E1015), 'light' = pure white tile (#FFFFFF) */
  variant?: BrandLogoVariant;
  className?: string;
  title?: string;
}

const PALETTES: Record<
  BrandLogoVariant,
  { bg: string; hero: string; primaryBranch: string; secondaryBranch: string; spark: string }
> = {
  dark: {
    bg: '#0E1015',
    hero: '#FFFFFF',
    primaryBranch: '#4F46E5',
    secondaryBranch: '#A5B4FC',
    spark: '#FF5436'
  },
  light: {
    bg: '#FFFFFF',
    hero: '#0E1015',
    primaryBranch: '#4F46E5',
    secondaryBranch: '#A5B4FC',
    spark: '#FF5436'
  }
};

/**
 * MindFlowy modern flat geometric "Spark-to-Bloom" logo mark (zero gradients, zero strokes).
 * Supports both black-background ('dark') and white-background ('light') variants.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  variant = 'dark',
  className = '',
  title = 'MindFlowy'
}) => {
  const colors = PALETTES[variant];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="24 24 464 464"
      role="img"
      aria-label={title}
      className={className}
    >
      <rect x="24" y="24" width="464" height="464" rx="112" ry="112" fill={colors.bg} />
      <path
        d="M 316 114 L 332 114 A 74 74 0 0 1 406 188 A 74 74 0 0 1 332 262 L 252 262 A 10 10 0 0 1 242 252 L 242 188 A 74 74 0 0 1 316 114 Z"
        fill={colors.hero}
      />
      <path
        d="M 164 146 A 58 58 0 0 1 222 204 L 222 252 A 10 10 0 0 1 212 262 L 164 262 A 58 58 0 0 1 106 204 A 58 58 0 0 1 164 146 Z"
        fill={colors.primaryBranch}
      />
      <path
        d="M 252 282 L 300 282 A 58 58 0 0 1 358 340 A 58 58 0 0 1 300 398 A 58 58 0 0 1 242 340 L 242 292 A 10 10 0 0 1 252 282 Z"
        fill={colors.secondaryBranch}
      />
      <path
        d="M 170 282 C 187.2 316.8 187.2 316.8 222 334 C 187.2 351.2 187.2 351.2 170 386 C 152.8 351.2 152.8 351.2 118 334 C 152.8 316.8 152.8 316.8 170 282 Z"
        fill={colors.spark}
      />
    </svg>
  );
};
