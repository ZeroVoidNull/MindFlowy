/**
 * Minimal ambient type shims for browser-guarded (`typeof document !== 'undefined'`)
 * helpers inside `src/core/io/*` and `src/core/layout/measure.ts` when typechecked
 * under `tsconfig.node.json` (`lib: ["ES2022"]`, `types: ["node"]`).
 * Not imported by renderer code (`tsconfig.json` already provides full DOM libs).
 */

type BufferSource = NodeJS.BufferSource;

interface CanvasRenderingContext2D {
  font: string;
  measureText(text: string): { width: number };
  scale(x: number, y: number): void;
  drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
}

interface HTMLCanvasElement {
  width: number;
  height: number;
  getContext(contextId: '2d'): CanvasRenderingContext2D | null;
  toBlob(callback: (blob: Blob | null) => void, type?: string): void;
}

interface HTMLImageElement {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
}

declare var Image: {
  new (): HTMLImageElement;
};

declare var DOMParser: {
  new (): {
    parseFromString(
      str: string,
      type: string
    ): {
      documentElement: {
        getAttribute(name: string): string | null;
      };
    };
  };
};

declare var ClipboardItem: {
  new (items: Record<string, Blob>): unknown;
};

interface Navigator {
  readonly clipboard?: {
    write(items: unknown[]): Promise<void>;
  };
}

declare var document: {
  createElement(tagName: 'canvas'): HTMLCanvasElement;
};
