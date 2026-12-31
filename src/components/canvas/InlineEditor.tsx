import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../core/i18n';
import type { LayoutNode } from '../../core/model/types';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';

interface Props {
  node: LayoutNode;
  originX: number;
  originY: number;
  scale: number;
  onCommit: (title: string) => void;
  onCancel: () => void;
}

export const InlineEditor: React.FC<Props> = ({
  node,
  originX,
  originY,
  scale,
  onCommit,
  onCancel
}) => {
  const { t } = useI18n();
  const [value, setValue] = useState(node.topic.title);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);
  const settledRef = useRef(false);

  useEffect(() => {
    settledRef.current = false;
    setValue(node.topic.title);
    const el = textareaRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [node.id, node.topic.title]);

  const commitOnce = (nextVal: string) => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCommit(nextVal);
  };

  const cancelOnce = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCancel();
  };

  const lines = value.split(/\r?\n/);
  const maxChars = Math.max(8, ...lines.map((l) => l.length));
  const fontSize = Math.max(13, node.style.fontSize * scale);
  const lineHeight = fontSize * 1.4;

  const cx = originX + node.x * scale;
  const cy = originY + node.y * scale;
  const w = Math.max(150, node.width * scale + 28, Math.min(360 * scale, maxChars * fontSize * 0.95 + 32));
  const h = Math.max(36, node.height * scale + 6, lines.length * lineHeight + 16);

  return (
    <textarea
      ref={textareaRef}
      value={value}
      rows={Math.max(1, lines.length)}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={() => {
        isComposingRef.current = false;
      }}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => commitOnce(value)}
      onKeyDown={(e) => {
        if (isComposingRef.current || isImeComposingKeyEvent(e)) return;
        if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          commitOnce(value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelOnce();
        }
      }}
      title={t('canvas.inlineTitleHint')}
      className="absolute z-40 rounded-ctl px-3 py-1.5 outline-none font-medium text-center shadow-xl resize-none overflow-hidden"
      style={{
        left: `${cx - w / 2}px`,
        top: `${cy - h / 2}px`,
        width: `${w}px`,
        height: `${h}px`,
        fontSize: `${fontSize}px`,
        lineHeight: `${lineHeight}px`,
        background: 'var(--wb-surface)',
        color: 'var(--wb-text)',
        border: '1.5px solid var(--wb-accent)'
      }}
    />
  );
};

interface InlineLabelEditorProps {
  initialValue: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const InlineLabelEditor: React.FC<InlineLabelEditorProps> = ({
  initialValue,
  onCommit,
  onCancel,
  className,
  style
}) => {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);
  const settledRef = useRef(false);

  useEffect(() => {
    settledRef.current = false;
    setValue(initialValue);
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [initialValue]);

  const commitOnce = (nextVal: string) => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCommit(nextVal);
  };

  const cancelOnce = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCancel();
  };

  return (
    <input
      ref={inputRef}
      value={value}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={() => {
        isComposingRef.current = false;
      }}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => commitOnce(value)}
      onKeyDown={(e) => {
        if (isComposingRef.current || isImeComposingKeyEvent(e)) return;
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          commitOnce(value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelOnce();
        }
      }}
      className={className}
      style={style}
    />
  );
};
