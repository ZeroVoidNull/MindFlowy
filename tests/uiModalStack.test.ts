import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUIStore } from '../src/store/useUIStore';

describe('useUIStore modal stack & dirty guard', () => {
  beforeEach(() => {
    useUIStore.getState().closeAllModals();
  });

  it('pushes parent modal onto stack and pops back on closeModal', () => {
    const ui = useUIStore.getState();

    ui.openModal('settings');
    expect(useUIStore.getState().activeModal).toBe('settings');
    expect(useUIStore.getState().modalStack).toEqual([]);

    ui.openModal('licenses', { push: true });
    expect(useUIStore.getState().activeModal).toBe('licenses');
    expect(useUIStore.getState().modalStack).toEqual(['settings']);

    // Re-opening same modal with push does not push duplicate
    ui.openModal('licenses', { push: true });
    expect(useUIStore.getState().activeModal).toBe('licenses');
    expect(useUIStore.getState().modalStack).toEqual(['settings']);

    // Closing pops back to settings
    useUIStore.getState().closeModal();
    expect(useUIStore.getState().activeModal).toBe('settings');
    expect(useUIStore.getState().modalStack).toEqual([]);

    // Closing again returns to editor ('none')
    useUIStore.getState().closeModal();
    expect(useUIStore.getState().activeModal).toBe('none');
    expect(useUIStore.getState().modalStack).toEqual([]);
  });

  it('resets modalStack on top-level openModal and closeAllModals', () => {
    const ui = useUIStore.getState();

    ui.openModal('settings');
    ui.openModal('shortcuts', { push: true });
    expect(useUIStore.getState().modalStack).toEqual(['settings']);

    // Top-level openModal resets stack
    ui.openModal('exportCenter');
    expect(useUIStore.getState().activeModal).toBe('exportCenter');
    expect(useUIStore.getState().modalStack).toEqual([]);

    // Multi-level push then closeAllModals clears everything
    ui.openModal('home');
    ui.openModal('versionHistory', { push: true });
    expect(useUIStore.getState().modalStack).toEqual(['home']);

    useUIStore.getState().closeAllModals();
    expect(useUIStore.getState().activeModal).toBe('none');
    expect(useUIStore.getState().modalStack).toEqual([]);
  });

  it('toggles modals open and closed cleanly', () => {
    const ui = useUIStore.getState();

    ui.toggleModal('settings');
    expect(useUIStore.getState().activeModal).toBe('settings');

    ui.toggleModal('settings');
    expect(useUIStore.getState().activeModal).toBe('none');

    // Toggling a different modal switches to it and resets stack
    ui.openModal('settings');
    ui.openModal('pluginManager', { push: true });
    ui.toggleModal('home');
    expect(useUIStore.getState().activeModal).toBe('home');
    expect(useUIStore.getState().modalStack).toEqual([]);
  });

  it('restores parent modal when cancelling unsavedGuard and closes all on proceed', async () => {
    const proceed = vi.fn(() => {
      useUIStore.getState().closeAllModals();
    });

    // When not dirty, proceeds immediately without opening unsavedGuard
    useUIStore.getState().openModal('home');
    useUIStore.getState().requestWithDirtyGuard(false, '新建', proceed);
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().activeModal).toBe('none');

    // When dirty from inside home -> versionHistory, cancelling restores versionHistory then home
    useUIStore.getState().openModal('home');
    useUIStore.getState().openModal('versionHistory', { push: true });
    useUIStore.getState().requestWithDirtyGuard(true, '恢复快照', proceed);

    expect(useUIStore.getState().activeModal).toBe('unsavedGuard');
    expect(useUIStore.getState().modalStack).toEqual(['home', 'versionHistory']);
    expect(useUIStore.getState().pendingDirtyAction?.title).toBe('恢复快照');

    // Cancel returns to versionHistory
    useUIStore.getState().clearPendingDirtyAction();
    expect(useUIStore.getState().activeModal).toBe('versionHistory');
    expect(useUIStore.getState().modalStack).toEqual(['home']);
    expect(useUIStore.getState().pendingDirtyAction).toBeNull();

    // Re-trigger and proceed clears all modals
    useUIStore.getState().requestWithDirtyGuard(true, '恢复快照', proceed);
    const pending = useUIStore.getState().pendingDirtyAction;
    useUIStore.getState().clearPendingDirtyAction();
    await pending?.onProceed();
    expect(proceed).toHaveBeenCalledTimes(2);
    expect(useUIStore.getState().activeModal).toBe('none');
    expect(useUIStore.getState().modalStack).toEqual([]);
  });
});
