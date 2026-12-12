import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer';

enablePatches();

export interface HistoryEntry {
  reason: string;
  patches: Patch[];
  inversePatches: Patch[];
  timestamp: number;
}

export class CommandManager<T> {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxHistory: number;

  constructor(maxHistory = 150) {
    this.maxHistory = maxHistory;
  }

  execute(current: T, reason: string, recipe: (draft: T) => void): T {
    const [nextState, patches, inversePatches] = produceWithPatches(current, recipe);
    if (patches.length === 0) return current;

    this.undoStack.push({
      reason,
      patches,
      inversePatches,
      timestamp: Date.now()
    });
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    return nextState;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(current: T): { state: T; reason?: string } {
    const entry = this.undoStack.pop();
    if (!entry) return { state: current };
    const prevState = applyPatches(current as object, entry.inversePatches) as T;
    this.redoStack.push(entry);
    return { state: prevState, reason: entry.reason };
  }

  redo(current: T): { state: T; reason?: string } {
    const entry = this.redoStack.pop();
    if (!entry) return { state: current };
    const nextState = applyPatches(current as object, entry.patches) as T;
    this.undoStack.push(entry);
    return { state: nextState, reason: entry.reason };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
