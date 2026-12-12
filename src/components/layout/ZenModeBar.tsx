import React, { useEffect, useMemo, useState } from 'react';
import {
  Minimize2,
  Pause,
  Play,
  Presentation,
  Redo2,
  RotateCcw,
  Timer,
  Undo2
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { computeTopicTreeStats } from '../../core/model/treeUtils';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

const POMODORO_SECONDS = 25 * 60;

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const ZenModeBar: React.FC = () => {
  const { t } = useI18n();
  const zenMode = useUIStore((s) => s.zenMode);
  const setZenMode = useUIStore((s) => s.setZenMode);
  const openPitchMode = useUIStore((s) => s.openPitchMode);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const canUndo = useWorkbookStore((s) => s.canUndo);
  const canRedo = useWorkbookStore((s) => s.canRedo);
  const undo = useWorkbookStore((s) => s.undo);
  const redo = useWorkbookStore((s) => s.redo);

  const [timerMode, setTimerMode] = useState<'stopwatch' | 'pomodoro'>('stopwatch');
  const [running, setRunning] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pomodoroLeft, setPomodoroLeft] = useState(POMODORO_SECONDS);

  useEffect(() => {
    if (!zenMode) return;
    setElapsedSec(0);
    setPomodoroLeft(POMODORO_SECONDS);
    setRunning(true);
  }, [zenMode]);

  useEffect(() => {
    if (!zenMode || !running) return;
    const id = window.setInterval(() => {
      if (timerMode === 'stopwatch') {
        setElapsedSec((prev) => prev + 1);
      } else {
        setPomodoroLeft((prev) => {
          if (prev <= 1) {
            setRunning(false);
            showToast(t('zen.pomodoroDone'));
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [zenMode, running, timerMode, showToast, t]);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const stats = useMemo(() => computeTopicTreeStats(sheet.rootTopic), [sheet.rootTopic]);

  if (!zenMode) return null;

  const displayTime =
    timerMode === 'stopwatch' ? formatSeconds(elapsedSec) : formatSeconds(pomodoroLeft);

  return (
    <div
      id="zen-mode-bar"
      className="fixed top-3.5 left-1/2 -translate-x-1/2 z-40 wb-glass-strong rounded-full px-3 py-1.5 flex items-center gap-2 text-[12.5px] opacity-85 hover:opacity-100 transition-opacity duration-200 mf-island-in"
    >
      <span
        className="font-semibold max-w-[160px] truncate pl-1"
        style={{ color: 'var(--wb-text)' }}
        title={docTitle}
      >
        {docTitle}
      </span>

      <div className="w-px h-4 shrink-0" style={{ background: 'var(--wb-border)' }} />

      {/* Live topic & char stats */}
      <span className="wb-num text-[12px] whitespace-nowrap" style={{ color: 'var(--wb-text-secondary)' }}>
        {t('zen.stats', { topics: stats.topicCount, chars: stats.charCount })}
      </span>

      <div className="w-px h-4 shrink-0" style={{ background: 'var(--wb-border)' }} />

      {/* Focus timer / Pomodoro */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setTimerMode((m) => (m === 'stopwatch' ? 'pomodoro' : 'stopwatch'));
            setRunning(true);
          }}
          className="wb-btn h-7 px-2 rounded-full flex items-center gap-1.5 font-mono text-[12px]"
          style={{
            color: timerMode === 'pomodoro' ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
            background: timerMode === 'pomodoro' ? 'var(--wb-accent-soft)' : undefined
          }}
          title={t('zen.switchTimerMode')}
        >
          <Timer size={13} />
          <span className="wb-num">{displayTime}</span>
        </button>

        <button
          type="button"
          onClick={() => setRunning((r) => !r)}
          className="wb-btn w-7 h-7 rounded-full flex items-center justify-center"
          style={{ color: 'var(--wb-text-secondary)' }}
          title={running ? t('zen.pauseTimer') : t('zen.resumeTimer')}
        >
          {running ? <Pause size={13} /> : <Play size={13} />}
        </button>

        <button
          type="button"
          onClick={() => {
            setElapsedSec(0);
            setPomodoroLeft(POMODORO_SECONDS);
          }}
          className="wb-btn w-7 h-7 rounded-full flex items-center justify-center"
          style={{ color: 'var(--wb-text-secondary)' }}
          title={t('zen.resetTimer')}
        >
          <RotateCcw size={12.5} />
        </button>
      </div>

      <div className="w-px h-4 shrink-0" style={{ background: 'var(--wb-border)' }} />

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          className="wb-btn w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-35"
          title={t('toolbar.undo')}
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          className="wb-btn w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-35"
          title={t('toolbar.redo')}
        >
          <Redo2 size={14} />
        </button>
        <button
          type="button"
          onClick={() => openPitchMode(0)}
          className="wb-btn w-7 h-7 rounded-full flex items-center justify-center"
          style={{ color: 'var(--wb-text-secondary)' }}
          title={t('pitch.startTooltip')}
        >
          <Presentation size={14} />
        </button>
      </div>

      <button
        type="button"
        onClick={() => setZenMode(false)}
        className="wb-primary-btn h-7 px-3 rounded-full text-[12px] font-medium flex items-center gap-1.5 shrink-0"
      >
        <Minimize2 size={13} />
        <span>{t('zen.exit')}</span>
      </button>
    </div>
  );
};
