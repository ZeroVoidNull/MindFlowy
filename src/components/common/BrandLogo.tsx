import React, { useId } from 'react';

export type BrandLogoVariant = 'dark' | 'light';

export interface BrandLogoProps {
  size?: number;
  /** 'dark' = luminous warm palette for dark surfaces (default), 'light' = rich jewel palette for light surfaces */
  variant?: BrandLogoVariant;
  /** Render inside the rounded squircle container with warm bottom glow (default: true). Set false for frameless TitleBar mark. */
  framed?: boolean;
  className?: string;
  title?: string;
}

interface GradientStop {
  offset: string;
  color: string;
  opacity?: number;
}

interface BrandLogoPalette {
  bgTop: string;
  bgBot: string;
  ambient1: string;
  ambient2: string;
  ambient1Opacity: number;
  ambient1MidOpacity: number;
  ambient2Opacity: number;
  ambient2MidOpacity: number;
  bottomFloor: GradientStop[];
  bottomBounce: GradientStop[];
  rimColor: string;
  rimTopOpacity: number;
  rimMidOpacity: number;
  rimBotOpacity: number;
  bottomRim: GradientStop[];
  backUpper: GradientStop[];
  backRight: GradientStop[];
  backLeft: GradientStop[];
  front: GradientStop[];
  lift1Color: string;
  lift1Opacity: number;
  lift1MidOpacity: number;
  lift2Color: string;
  lift2Opacity: number;
  lift2MidOpacity: number;
  foldShadow: string;
  foldOpacity: number;
  foldMidOpacity: number;
}

const PALETTES: Record<BrandLogoVariant, BrandLogoPalette> = {
  dark: {
    bgTop: '#1E1A28',
    bgBot: '#13111B',
    ambient1: '#8B5CF6',
    ambient2: '#FB7185',
    ambient1Opacity: 0.12,
    ambient1MidOpacity: 0.029,
    ambient2Opacity: 0.114,
    ambient2MidOpacity: 0.026,
    bottomFloor: [
      { offset: '0%', color: '#FFAE63', opacity: 0.42 },
      { offset: '34%', color: '#F96B84', opacity: 0.24 },
      { offset: '68%', color: '#A855F7', opacity: 0.09 },
      { offset: '100%', color: '#13111B', opacity: 0 }
    ],
    bottomBounce: [
      { offset: '0%', color: '#FFD9A0', opacity: 0.34 },
      { offset: '55%', color: '#FF7B7C', opacity: 0.14 },
      { offset: '100%', color: '#FF7B7C', opacity: 0 }
    ],
    rimColor: '#FFF5EB',
    rimTopOpacity: 0.15,
    rimMidOpacity: 0.095,
    rimBotOpacity: 0.06,
    bottomRim: [
      { offset: '0%', color: '#FFE0B2', opacity: 0.92 },
      { offset: '36%', color: '#FF9768', opacity: 0.56 },
      { offset: '72%', color: '#EC4899', opacity: 0.2 },
      { offset: '100%', color: '#FFFFFF', opacity: 0 }
    ],
    backUpper: [
      { offset: '0%', color: '#5B67F8' },
      { offset: '32%', color: '#8B5CF6' },
      { offset: '64%', color: '#D954C6' },
      { offset: '90%', color: '#FF6B8B' },
      { offset: '100%', color: '#FF6B8B' }
    ],
    backRight: [
      { offset: '0%', color: '#D9468F' },
      { offset: '45%', color: '#FB7A5B' },
      { offset: '100%', color: '#FFC25C' }
    ],
    backLeft: [
      { offset: '0%', color: '#7A5CFF' },
      { offset: '16%', color: '#7A5CFF' },
      { offset: '58%', color: '#A855F7' },
      { offset: '100%', color: '#C0429E' }
    ],
    front: [
      { offset: '0%', color: '#7A5CFF' },
      { offset: '8%', color: '#7A5CFF' },
      { offset: '25%', color: '#EA5898' },
      { offset: '50%', color: '#FF9B62' },
      { offset: '67%', color: '#FFCC70' },
      { offset: '85%', color: '#FF7B7C' },
      { offset: '92%', color: '#FF6B8B' },
      { offset: '100%', color: '#FF6B8B' }
    ],
    lift1Color: '#FFF5DF',
    lift1Opacity: 0.24,
    lift1MidOpacity: 0.108,
    lift2Color: '#FFE4EC',
    lift2Opacity: 0.204,
    lift2MidOpacity: 0.06,
    foldShadow: '#1F0924',
    foldOpacity: 0.62,
    foldMidOpacity: 0.17
  },
  light: {
    bgTop: '#FFFFFF',
    bgBot: '#FBF4F2',
    ambient1: '#A855F7',
    ambient2: '#FB923C',
    ambient1Opacity: 0.07,
    ambient1MidOpacity: 0.017,
    ambient2Opacity: 0.067,
    ambient2MidOpacity: 0.015,
    bottomFloor: [
      { offset: '0%', color: '#FF9C66', opacity: 0.24 },
      { offset: '40%', color: '#F472B6', opacity: 0.13 },
      { offset: '75%', color: '#C084FC', opacity: 0.05 },
      { offset: '100%', color: '#FFFFFF', opacity: 0 }
    ],
    bottomBounce: [
      { offset: '0%', color: '#FF9F68', opacity: 0.16 },
      { offset: '55%', color: '#FF7B7C', opacity: 0.06 },
      { offset: '100%', color: '#FF7B7C', opacity: 0 }
    ],
    rimColor: '#3B1D2E',
    rimTopOpacity: 0.07,
    rimMidOpacity: 0.077,
    rimBotOpacity: 0.1,
    bottomRim: [
      { offset: '0%', color: '#FB8C5B', opacity: 0.55 },
      { offset: '45%', color: '#EC4899', opacity: 0.28 },
      { offset: '100%', color: '#FFFFFF', opacity: 0 }
    ],
    backUpper: [
      { offset: '0%', color: '#4F52EB' },
      { offset: '32%', color: '#7C3AED' },
      { offset: '64%', color: '#C026A8' },
      { offset: '90%', color: '#EE4574' },
      { offset: '100%', color: '#EE4574' }
    ],
    backRight: [
      { offset: '0%', color: '#BE185D' },
      { offset: '45%', color: '#EA580C' },
      { offset: '100%', color: '#F59E0B' }
    ],
    backLeft: [
      { offset: '0%', color: '#6746F0' },
      { offset: '16%', color: '#6746F0' },
      { offset: '58%', color: '#9333EA' },
      { offset: '100%', color: '#A21CAF' }
    ],
    front: [
      { offset: '0%', color: '#6746F0' },
      { offset: '8%', color: '#6746F0' },
      { offset: '25%', color: '#DB2777' },
      { offset: '50%', color: '#F97316' },
      { offset: '67%', color: '#FBB03B' },
      { offset: '85%', color: '#F4566B' },
      { offset: '92%', color: '#EE4574' },
      { offset: '100%', color: '#EE4574' }
    ],
    lift1Color: '#FFF7E6',
    lift1Opacity: 0.18,
    lift1MidOpacity: 0.081,
    lift2Color: '#FFE4E6',
    lift2Opacity: 0.153,
    lift2MidOpacity: 0.045,
    foldShadow: '#2A0B2E',
    foldOpacity: 0.48,
    foldMidOpacity: 0.13
  }
};

const BACK_UPPER_M =
  'M 101.00 296.00 L 101.00 174.00 A 40.00 40.00 0 0 1 172.22 148.99 L 227.90 218.51 A 36.00 36.00 0 0 0 284.10 218.51 L 339.78 148.99 A 40.00 40.00 0 0 1 372.50 134.03';
const BACK_RIGHT_LOOP =
  'M 411.00 174.00 L 411.00 338.00 A 40.00 40.00 0 0 1 342.72 366.28 L 300.72 324.28';
const BACK_LEFT_DIAG =
  'M 139.50 377.97 A 40.00 40.00 0 0 0 169.28 366.28 L 211.28 324.28';
const FRONT_WAVE =
  'M 141.00 378.00 A 40.00 40.00 0 0 1 101.00 338.00 L 101.00 294.00 A 40.00 40.00 0 0 1 168.74 265.19 L 232.42 326.49 A 34.00 34.00 0 0 0 280.48 325.59 L 399.80 201.75 A 40.00 40.00 0 0 0 371.00 134.00';

/**
 * MindFlowy Neural Expressive folded-ribbon "M" logo mark.
 * Supports both framed squircle app icon (with warm bottom glow) and frameless TitleBar mark.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  variant = 'dark',
  framed = true,
  className = '',
  title = 'MindFlowy'
}) => {
  const uid = useId().replace(/:/g, '');
  const p = PALETTES[variant];
  const id = (name: string) => `${uid}-${name}`;

  const renderStops = (stops: GradientStop[]) =>
    stops.map((s, idx) => (
      <stop
        key={idx}
        offset={s.offset}
        stopColor={s.color}
        stopOpacity={s.opacity}
      />
    ));

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={framed ? '24 24 464 464' : '70 70 372 372'}
      fill="none"
      role="img"
      aria-label={title}
      className={className}
    >
      <defs>
        {framed && (
          <>
            <linearGradient id={id('bgGrad')} x1="256" y1="24" x2="256" y2="488" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={p.bgTop} />
              <stop offset="100%" stopColor={p.bgBot} />
            </linearGradient>
            <radialGradient id={id('ambient1')} cx="165" cy="215" r="215" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={p.ambient1} stopOpacity={p.ambient1Opacity} />
              <stop offset="58%" stopColor={p.ambient1} stopOpacity={p.ambient1MidOpacity} />
              <stop offset="100%" stopColor={p.ambient1} stopOpacity={0} />
            </radialGradient>
            <radialGradient id={id('ambient2')} cx="350" cy="195" r="210" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={p.ambient2} stopOpacity={p.ambient2Opacity} />
              <stop offset="58%" stopColor={p.ambient2} stopOpacity={p.ambient2MidOpacity} />
              <stop offset="100%" stopColor={p.ambient2} stopOpacity={0} />
            </radialGradient>
            <radialGradient
              id={id('bottomFloorGlow')}
              cx="256"
              cy="494"
              r="248"
              gradientUnits="userSpaceOnUse"
              gradientTransform="translate(256 494) scale(1.28 0.64) translate(-256 -494)"
            >
              {renderStops(p.bottomFloor)}
            </radialGradient>
            <radialGradient
              id={id('bottomBounceGlow')}
              cx="256"
              cy="488"
              r="165"
              gradientUnits="userSpaceOnUse"
              gradientTransform="translate(256 488) scale(1.45 0.22) translate(-256 -488)"
            >
              {renderStops(p.bottomBounce)}
            </radialGradient>
            <linearGradient id={id('rimGrad')} x1="256" y1="24" x2="256" y2="488" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={p.rimColor} stopOpacity={p.rimTopOpacity} />
              <stop offset="50%" stopColor={p.rimColor} stopOpacity={p.rimMidOpacity} />
              <stop offset="100%" stopColor={p.rimColor} stopOpacity={p.rimBotOpacity} />
            </linearGradient>
            <radialGradient
              id={id('bottomRimGlow')}
              cx="256"
              cy="487"
              r="175"
              gradientUnits="userSpaceOnUse"
              gradientTransform="translate(256 487) scale(1.25 0.65) translate(-256 -487)"
            >
              {renderStops(p.bottomRim)}
            </radialGradient>
            <clipPath id={id('tileClip')}>
              <rect x="24" y="24" width="464" height="464" rx="112" ry="112" />
            </clipPath>
          </>
        )}

        <linearGradient id={id('backUpperGrad')} x1="101" y1="215" x2="371" y2="134" gradientUnits="userSpaceOnUse">
          {renderStops(p.backUpper)}
        </linearGradient>
        <linearGradient id={id('backRightGrad')} x1="411" y1="174" x2="325" y2="374" gradientUnits="userSpaceOnUse">
          {renderStops(p.backRight)}
        </linearGradient>
        <linearGradient id={id('backLeftGrad')} x1="141" y1="378" x2="211" y2="324" gradientUnits="userSpaceOnUse">
          {renderStops(p.backLeft)}
        </linearGradient>
        <linearGradient id={id('frontGrad')} x1="141" y1="378" x2="371" y2="134" gradientUnits="userSpaceOnUse">
          {renderStops(p.front)}
        </linearGradient>
        <radialGradient id={id('frontLift1')} cx="252" cy="300" r="116" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.lift1Color} stopOpacity={p.lift1Opacity} />
          <stop offset="45%" stopColor="#FFE4B8" stopOpacity={p.lift1MidOpacity} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
        </radialGradient>
        <radialGradient id={id('frontLift2')} cx="404" cy="184" r="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.lift2Color} stopOpacity={p.lift2Opacity} />
          <stop offset="50%" stopColor="#FECDD3" stopOpacity={p.lift2MidOpacity} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
        </radialGradient>
        <linearGradient id={id('foldLeftPillar')} x1="101" y1="274" x2="101" y2="204" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.foldShadow} stopOpacity={p.foldOpacity} />
          <stop offset="52%" stopColor={p.foldShadow} stopOpacity={p.foldMidOpacity} />
          <stop offset="100%" stopColor={p.foldShadow} stopOpacity={0} />
        </linearGradient>
        <linearGradient id={id('foldRightPillar')} x1="411" y1="186" x2="411" y2="266" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.foldShadow} stopOpacity={p.foldOpacity} />
          <stop offset="52%" stopColor={p.foldShadow} stopOpacity={p.foldMidOpacity} />
          <stop offset="100%" stopColor={p.foldShadow} stopOpacity={0} />
        </linearGradient>
        <linearGradient id={id('foldRightDiag')} x1="300" y1="324" x2="344" y2="368" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.foldShadow} stopOpacity={p.foldOpacity} />
          <stop offset="52%" stopColor={p.foldShadow} stopOpacity={p.foldMidOpacity} />
          <stop offset="100%" stopColor={p.foldShadow} stopOpacity={0} />
        </linearGradient>
        <linearGradient id={id('foldLeftDiag')} x1="212" y1="324" x2="168" y2="368" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.foldShadow} stopOpacity={p.foldOpacity} />
          <stop offset="52%" stopColor={p.foldShadow} stopOpacity={p.foldMidOpacity} />
          <stop offset="100%" stopColor={p.foldShadow} stopOpacity={0} />
        </linearGradient>
      </defs>

      {framed && (
        <>
          <g clipPath={`url(#${id('tileClip')})`}>
            <rect x="24" y="24" width="464" height="464" fill={`url(#${id('bgGrad')})`} />
            <rect x="24" y="24" width="464" height="464" fill={`url(#${id('ambient1')})`} />
            <rect x="24" y="24" width="464" height="464" fill={`url(#${id('ambient2')})`} />
            <rect x="24" y="24" width="464" height="464" fill={`url(#${id('bottomFloorGlow')})`} />
            <rect x="24" y="24" width="464" height="464" fill={`url(#${id('bottomBounceGlow')})`} />
          </g>
          <rect
            x="25"
            y="25"
            width="462"
            height="462"
            rx="111"
            ry="111"
            fill="none"
            stroke={`url(#${id('rimGrad')})`}
            strokeWidth="2"
          />
          <rect
            x="25"
            y="25"
            width="462"
            height="462"
            rx="111"
            ry="111"
            fill="none"
            stroke={`url(#${id('bottomRimGlow')})`}
            strokeWidth="2.8"
          />
        </>
      )}

      <g strokeLinecap="butt" strokeLinejoin="round">
        <path d={BACK_UPPER_M} stroke={`url(#${id('backUpperGrad')})`} strokeWidth="32" />
        <path d="M 101.00 296.00 L 101.00 202.00" stroke={`url(#${id('foldLeftPillar')})`} strokeWidth="32" />

        <path d={BACK_RIGHT_LOOP} stroke={`url(#${id('backRightGrad')})`} strokeWidth="32" />
        <path d="M 411.00 174.00 L 411.00 268.00" stroke={`url(#${id('foldRightPillar')})`} strokeWidth="32" />
        <path d="M 342.72 366.28 L 300.72 324.28" stroke={`url(#${id('foldRightDiag')})`} strokeWidth="32" />

        <path d={BACK_LEFT_DIAG} stroke={`url(#${id('backLeftGrad')})`} strokeWidth="32" />
        <path d="M 169.28 366.28 L 211.28 324.28" stroke={`url(#${id('foldLeftDiag')})`} strokeWidth="32" />

        <path d={FRONT_WAVE} stroke={`url(#${id('frontGrad')})`} strokeWidth="32" />
        <path d={FRONT_WAVE} stroke={`url(#${id('frontLift1')})`} strokeWidth="32" />
        <path d={FRONT_WAVE} stroke={`url(#${id('frontLift2')})`} strokeWidth="32" />
      </g>
    </svg>
  );
};
