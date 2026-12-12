import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../core/i18n';
import type { LayoutNode } from '../../core/model/types';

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

  useEffect(() => {
    setValue(node.topic.title);
    const el = textareaRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [node.id, node.topic.title]);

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
      onBlur={() => onCommit(value)}
      onKeyDown={(e) => {
        if (isComposingRef.current || e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onCommit(value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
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
