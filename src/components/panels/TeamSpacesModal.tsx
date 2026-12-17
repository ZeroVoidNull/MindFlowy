import React, { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  FolderOpen,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import type {
  RemoteDirectoryUser,
  RemoteTeamSpace,
  RemoteTeamSpaceRole
} from '../../platform/remoteServerClient';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { SelectControl } from '../common/SelectControl';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export const TeamSpacesModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);
  const platformKind = useUIStore((s) => s.platformKind);

  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const currentUser = useRemoteServerStore((s) => s.currentUser);
  const teamSpaces = useRemoteServerStore((s) => s.teamSpaces);
  const teamSpacesLoading = useRemoteServerStore((s) => s.teamSpacesLoading);
  const activeRemoteSpaceId = useRemoteServerStore((s) => s.activeRemoteSpaceId);
  const setActiveWorkspaceScope = useRemoteServerStore((s) => s.setActiveWorkspaceScope);
  const setActiveRemoteSpaceId = useRemoteServerStore((s) => s.setActiveRemoteSpaceId);
  const refreshTeamSpaces = useRemoteServerStore((s) => s.refreshTeamSpaces);
  const createTeamSpace = useRemoteServerStore((s) => s.createTeamSpace);
  const updateTeamSpace = useRemoteServerStore((s) => s.updateTeamSpace);
  const deleteTeamSpace = useRemoteServerStore((s) => s.deleteTeamSpace);
  const addTeamSpaceMember = useRemoteServerStore((s) => s.addTeamSpaceMember);
  const updateTeamSpaceMemberRole = useRemoteServerStore((s) => s.updateTeamSpaceMemberRole);
  const removeTeamSpaceMember = useRemoteServerStore((s) => s.removeTeamSpaceMember);
  const listUserDirectory = useRemoteServerStore((s) => s.listUserDirectory);

  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [directory, setDirectory] = useState<RemoteDirectoryUser[]>([]);

  // Create Space Form
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createQuotaMb, setCreateQuotaMb] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit Space Form
  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editQuotaMb, setEditQuotaMb] = useState('');

  // Add Member Form
  const [memberInput, setMemberInput] = useState('');
  const [memberRole, setMemberRole] = useState<RemoteTeamSpaceRole>('editor');
  const [confirmDeleteSpace, setConfirmDeleteSpace] = useState(false);

  useEffect(() => {
    if (activeModal !== 'teamSpaces' || connectionStatus !== 'connected') return;
    setConfirmDeleteSpace(false);
    setEditingMeta(false);
    void refreshTeamSpaces();
    void listUserDirectory()
      .then((list) => setDirectory(list))
      .catch(() => setDirectory([]));
  }, [activeModal, connectionStatus, refreshTeamSpaces, listUserDirectory]);

  useEffect(() => {
    if (activeModal !== 'teamSpaces') return;
    if (selectedId && teamSpaces.some((s) => s.id === selectedId)) return;
    if (activeRemoteSpaceId && teamSpaces.some((s) => s.id === activeRemoteSpaceId)) {
      setSelectedId(activeRemoteSpaceId);
    } else if (teamSpaces.length > 0) {
      setSelectedId(teamSpaces[0].id);
    } else {
      setSelectedId(null);
    }
  }, [activeModal, teamSpaces, selectedId, activeRemoteSpaceId]);

  if (activeModal !== 'teamSpaces') return null;

  const selectedSpace: RemoteTeamSpace | null =
    teamSpaces.find((s) => s.id === selectedId) || null;
  const canCreate =
    currentUser?.role === 'admin' || currentUser?.permissions?.canCreateSpaces !== false;

  const roleLabel = (role: RemoteTeamSpace['myRole']): string => {
    if (role === 'owner') return t('teamSpaces.roleOwner');
    if (role === 'admin' || role === 'system-admin') return t('teamSpaces.roleAdmin');
    if (role === 'editor') return t('teamSpaces.roleEditor');
    return t('teamSpaces.roleViewer');
  };

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) return;
    setBusy(true);
    try {
      const mb = Number(createQuotaMb);
      const quotaBytes =
        currentUser?.role === 'admin' && Number.isFinite(mb) && mb > 0
          ? Math.round(mb * 1024 * 1024)
          : null;
      const created = await createTeamSpace({
        name: createName.trim(),
        description: createDesc.trim() || undefined,
        quotaBytes
      });
      setSelectedId(created.id);
      setCreateName('');
      setCreateDesc('');
      setCreateQuotaMb('');
      setShowCreate(false);
      showToast(t('teamSpaces.createdToast', { name: created.name }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMeta = async () => {
    if (!selectedSpace || !editName.trim()) return;
    setBusy(true);
    try {
      const mb = Number(editQuotaMb);
      const quotaBytes =
        editQuotaMb.trim() === '' || !Number.isFinite(mb) || mb <= 0
          ? null
          : Math.round(mb * 1024 * 1024);
      await updateTeamSpace(selectedSpace.id, {
        name: editName.trim(),
        description: editDesc.trim(),
        ...(selectedSpace.myRole === 'owner' || currentUser?.role === 'admin'
          ? { quotaBytes }
          : {})
      });
      setEditingMeta(false);
      showToast(t('teamSpaces.updatedToast'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSpace || !memberInput.trim()) return;
    setBusy(true);
    try {
      await addTeamSpaceMember(selectedSpace.id, {
        usernameOrUserId: memberInput.trim(),
        role: memberRole
      });
      setMemberInput('');
      setMemberRole('editor');
      showToast(t('teamSpaces.memberAddedToast'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchToSpace = async (spaceId: string | null) => {
    if (platformKind === 'electron') {
      setActiveWorkspaceScope('remote');
    }
    setActiveRemoteSpaceId(spaceId);
    await refreshWorkspace();
    closeModal();
    showToast(
      spaceId
        ? t('teamSpaces.switchedToSpace', {
            name: teamSpaces.find((s) => s.id === spaceId)?.name || ''
          })
        : t('teamSpaces.switchedToPersonal')
    );
  };

  const existingMemberIds = new Set((selectedSpace?.members || []).map((m) => m.userId));
  const candidateUsers = directory.filter((u) => !existingMemberIds.has(u.id));

  return (
    <ModalShell
      modalId="teamSpaces"
      ariaLabel={t('teamSpaces.modalTitle')}
      onClose={closeModal}
      draggable
      resizable
      minSize={{ width: 640, height: 480 }}
      maxWidthClass="max-w-3xl"
      heightClass="max-h-[85vh]"
    >
      <ModalHeader
        icon={<Users size={16} />}
        title={t('teamSpaces.modalTitle')}
        subtitle={t('teamSpaces.modalSubtitle')}
        onClose={closeModal}
      />

      <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
        {/* Left List Column */}
        <div
          className="sm:w-[235px] shrink-0 border-b sm:border-b-0 sm:border-r p-3 flex flex-col gap-2 overflow-y-auto"
          style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--wb-text-muted)' }}>
              {t('teamSpaces.spaceListTitle')}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void refreshTeamSpaces()}
                className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
                title={t('common.refresh')}
              >
                <RefreshCw size={12} className={teamSpacesLoading ? 'animate-spin' : ''} />
              </button>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setShowCreate((v) => !v)}
                  className="wb-primary-btn h-6 px-2 rounded-ctl text-[11px] font-medium flex items-center gap-1"
                >
                  <Plus size={12} />
                  <span>{t('teamSpaces.createBtn')}</span>
                </button>
              )}
            </div>
          </div>

          {showCreate && (
            <form
              onSubmit={(e) => void handleCreateSpace(e)}
              className="p-2.5 rounded-ctl border space-y-2"
              style={{ borderColor: 'var(--wb-accent)', background: 'var(--wb-surface)' }}
            >
              <input
                autoFocus
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder={t('teamSpaces.namePlaceholder')}
                className="wb-input w-full h-7 px-2 text-[12px]"
                required
              />
              <input
                value={createDesc}
                onChange={(e) => setCreateDesc(e.target.value)}
                placeholder={t('teamSpaces.descPlaceholder')}
                className="wb-input w-full h-7 px-2 text-[12px]"
              />
              {currentUser?.role === 'admin' && (
                <input
                  type="number"
                  min={0}
                  value={createQuotaMb}
                  onChange={(e) => setCreateQuotaMb(e.target.value)}
                  placeholder={t('identity.quotaMbPlaceholder')}
                  className="wb-input w-full h-7 px-2 text-[12px]"
                />
              )}
              <div className="flex justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="wb-primary-btn h-6 px-2.5 rounded-ctl text-[11px] font-medium disabled:opacity-50"
                >
                  {t('common.confirm')}
                </button>
              </div>
            </form>
          )}

          {/* Personal Space shortcut */}
          <button
            type="button"
            onClick={() => void handleSwitchToSpace(null)}
            className="wb-row w-full px-2.5 py-2 rounded-ctl border text-left flex items-center justify-between gap-2 text-[12px]"
            style={{
              borderColor: !activeRemoteSpaceId ? 'var(--wb-accent)' : 'var(--wb-border)',
              background: !activeRemoteSpaceId ? 'var(--wb-accent-soft)' : 'var(--wb-surface)'
            }}
          >
            <span className="font-medium truncate">{t('teamSpaces.personalSpace')}</span>
            {!activeRemoteSpaceId && (
              <span className="text-[10px] font-semibold" style={{ color: 'var(--wb-accent)' }}>
                {t('remote.activeBadge')}
              </span>
            )}
          </button>

          {/* Team Spaces List */}
          {teamSpaces.length === 0 ? (
            <div className="text-[12px] py-6 text-center px-2" style={{ color: 'var(--wb-text-muted)' }}>
              {t('teamSpaces.emptyList')}
            </div>
          ) : (
            <div className="space-y-1">
              {teamSpaces.map((sp) => {
                const isSelected = sp.id === selectedId;
                const isActive = sp.id === activeRemoteSpaceId;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sp.id);
                      setEditingMeta(false);
                      setConfirmDeleteSpace(false);
                    }}
                    className="w-full px-2.5 py-2 rounded-ctl border text-left space-y-0.5 transition-colors"
                    style={{
                      borderColor: isSelected ? 'var(--wb-accent)' : 'var(--wb-border)',
                      background: isSelected ? 'var(--wb-accent-soft)' : 'var(--wb-surface)'
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold truncate">{sp.name}</span>
                      {isActive && (
                        <span
                          className="text-[9.5px] px-1.5 py-[1px] rounded-chip shrink-0"
                          style={{ background: 'var(--wb-accent)', color: '#fff' }}
                        >
                          {t('remote.activeBadge')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                      <span>{roleLabel(sp.myRole)}</span>
                      <span>
                        {sp.memberCount} · {sp.spaceUsage.fileCount}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Column */}
        <div className="flex-1 min-w-0 p-4 overflow-y-auto space-y-4 text-[13px]">
          {!selectedSpace ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-2">
              <Users size={28} style={{ color: 'var(--wb-text-muted)', opacity: 0.5 }} />
              <div className="text-[13px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('teamSpaces.selectHint')}
              </div>
            </div>
          ) : (
            <>
              {/* Space Header */}
              <div
                className="p-3.5 rounded-card border space-y-2.5"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
              >
                {editingMeta ? (
                  <div className="space-y-2">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder={t('teamSpaces.namePlaceholder')}
                      className="wb-input w-full h-8 px-2.5 text-[13px]"
                    />
                    <input
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder={t('teamSpaces.descPlaceholder')}
                      className="wb-input w-full h-8 px-2.5 text-[12px]"
                    />
                    {(selectedSpace.myRole === 'owner' || currentUser?.role === 'admin') && (
                      <input
                        type="number"
                        min={0}
                        value={editQuotaMb}
                        onChange={(e) => setEditQuotaMb(e.target.value)}
                        placeholder={t('identity.quotaMbPlaceholder')}
                        className="wb-input w-full h-8 px-2.5 text-[12px]"
                      />
                    )}
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingMeta(false)}
                        className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px]"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveMeta()}
                        className="wb-primary-btn h-7 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1"
                      >
                        <Check size={12} />
                        <span>{t('common.save')}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-[15px] font-semibold truncate">{selectedSpace.name}</h4>
                        <span
                          className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                        >
                          {roleLabel(selectedSpace.myRole)}
                        </span>
                        {!selectedSpace.canWrite && (
                          <span
                            className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                            style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#d97706' }}
                          >
                            {t('teamSpaces.readOnlyBadge')}
                          </span>
                        )}
                      </div>
                      {selectedSpace.description && (
                        <p className="text-[12px] mt-1" style={{ color: 'var(--wb-text-secondary)' }}>
                          {selectedSpace.description}
                        </p>
                      )}
                      <div className="text-[11.5px] mt-1.5" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('remote.spaceStats', {
                          count: selectedSpace.spaceUsage.fileCount,
                          size: formatBytes(selectedSpace.spaceUsage.totalBytes)
                        })}
                        {selectedSpace.quotaBytes
                          ? ` / ${formatBytes(selectedSpace.quotaBytes)}`
                          : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleSwitchToSpace(selectedSpace.id)}
                        className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1"
                      >
                        <FolderOpen size={12} />
                        <span>{t('teamSpaces.openSpaceBtn')}</span>
                      </button>
                      {selectedSpace.canManageMembers && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditName(selectedSpace.name);
                            setEditDesc(selectedSpace.description || '');
                            setEditQuotaMb(
                              selectedSpace.quotaBytes
                                ? String(Math.round(selectedSpace.quotaBytes / (1024 * 1024)))
                                : ''
                            );
                            setEditingMeta(true);
                          }}
                          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                          title={t('common.rename')}
                        >
                          <Edit3 size={13} />
                        </button>
                      )}
                      {selectedSpace.canDeleteSpace && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSpace((v) => !v)}
                          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                          style={{ color: 'var(--wb-danger)' }}
                          title={t('teamSpaces.deleteSpaceBtn')}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {confirmDeleteSpace && (
                  <div
                    className="p-2.5 rounded-ctl border flex flex-wrap items-center justify-between gap-2 text-[12px]"
                    style={{
                      background: 'var(--wb-danger-soft)',
                      borderColor: 'var(--wb-danger-border)'
                    }}
                  >
                    <span style={{ color: 'var(--wb-danger)' }}>
                      {t('teamSpaces.confirmDeleteSpace', { name: selectedSpace.name })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSpace(false)}
                        className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11.5px]"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await deleteTeamSpace(selectedSpace.id);
                            setConfirmDeleteSpace(false);
                            showToast(t('teamSpaces.deletedToast'));
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="h-6 px-2.5 rounded-ctl text-white text-[11.5px] font-medium"
                        style={{ background: 'var(--wb-danger)' }}
                      >
                        {t('common.delete')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Collaborators Roster */}
              <div className="space-y-2">
                <div className="text-[12.5px] font-semibold flex items-center justify-between">
                  <span>
                    {t('teamSpaces.membersTitle')} ({selectedSpace.members.length})
                  </span>
                </div>

                <div className="space-y-1.5">
                  {selectedSpace.members.map((m) => {
                    const isSelf = m.userId === currentUser?.id;
                    const isOwnerActor =
                      selectedSpace.myRole === 'owner' || currentUser?.role === 'admin';
                    const canEditMember =
                      selectedSpace.canManageMembers &&
                      !isSelf &&
                      (isOwnerActor || (m.role !== 'owner' && m.role !== 'admin'));
                    const canLeave = isSelf && m.role !== 'owner';

                    return (
                      <div
                        key={m.userId}
                        className="px-3 py-2 rounded-ctl border flex flex-wrap items-center justify-between gap-2 text-[12px]"
                        style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold flex items-center gap-1.5">
                            <span className="truncate">{m.displayName}</span>
                            <span className="font-mono font-normal opacity-75">@{m.username}</span>
                            {isSelf && (
                              <span className="text-[10px] opacity-65">({t('teamSpaces.youBadge')})</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {canEditMember ? (
                            <SelectControl
                              value={m.role}
                              disabled={busy}
                              onChange={async (val) => {
                                const nextRole = val as RemoteTeamSpaceRole;
                                setBusy(true);
                                try {
                                  await updateTeamSpaceMemberRole(
                                    selectedSpace.id,
                                    m.userId,
                                    nextRole
                                  );
                                  showToast(t('teamSpaces.memberUpdatedToast'));
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : t('toasts.serverLoadFailed')
                                  );
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="h-7 text-[11.5px] min-w-[96px]"
                              align="right"
                              options={[
                                { value: 'viewer', label: t('teamSpaces.roleViewer') },
                                { value: 'editor', label: t('teamSpaces.roleEditor') },
                                ...(isOwnerActor
                                  ? [
                                      { value: 'admin', label: t('teamSpaces.roleAdmin') },
                                      { value: 'owner', label: t('teamSpaces.roleOwnerTransfer') }
                                    ]
                                  : [])
                              ]}
                            />
                          ) : (
                            <span
                              className="text-[11px] px-2 py-0.5 rounded-chip font-medium"
                              style={{
                                background: 'var(--wb-surface-muted)',
                                color: 'var(--wb-text-secondary)'
                              }}
                            >
                              {roleLabel(m.role)}
                            </span>
                          )}

                          {canEditMember && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  await removeTeamSpaceMember(selectedSpace.id, m.userId);
                                  showToast(t('teamSpaces.memberRemovedToast'));
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : t('toasts.serverLoadFailed')
                                  );
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                              style={{ color: 'var(--wb-danger)' }}
                              title={t('teamSpaces.removeMemberBtn')}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}

                          {canLeave && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  await removeTeamSpaceMember(selectedSpace.id, m.userId);
                                  showToast(t('teamSpaces.leftSpaceToast'));
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : t('toasts.serverLoadFailed')
                                  );
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px] flex items-center gap-1"
                              style={{ color: 'var(--wb-danger)' }}
                            >
                              <LogOut size={11} />
                              <span>{t('teamSpaces.leaveSpaceBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Collaborator Form */}
                {selectedSpace.canManageMembers && (
                  <form
                    onSubmit={(e) => void handleAddMember(e)}
                    className="pt-2.5 border-t space-y-2"
                    style={{ borderColor: 'var(--wb-border)' }}
                  >
                    <div className="text-[12px] font-semibold flex items-center gap-1.5">
                      <UserPlus size={13} />
                      <span>{t('teamSpaces.addMemberTitle')}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        list="mf-team-user-directory"
                        value={memberInput}
                        onChange={(e) => setMemberInput(e.target.value)}
                        placeholder={t('teamSpaces.memberUsernamePlaceholder')}
                        className="wb-input flex-1 min-w-[160px] h-8 px-2.5 text-[12px]"
                        required
                      />
                      <datalist id="mf-team-user-directory">
                        {candidateUsers.map((u) => (
                          <option key={u.id} value={u.username}>
                            {u.displayName} (@{u.username})
                          </option>
                        ))}
                      </datalist>

                      <SelectControl
                        value={memberRole}
                        onChange={(val) => setMemberRole(val as RemoteTeamSpaceRole)}
                        className="h-8 text-[12px] min-w-[104px]"
                        options={[
                          { value: 'editor', label: t('teamSpaces.roleEditor') },
                          { value: 'viewer', label: t('teamSpaces.roleViewer') },
                          ...(selectedSpace.myRole === 'owner' || currentUser?.role === 'admin'
                            ? [{ value: 'admin', label: t('teamSpaces.roleAdmin') }]
                            : [])
                        ]}
                      />

                      <button
                        type="submit"
                        disabled={busy || !memberInput.trim()}
                        className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium disabled:opacity-50"
                      >
                        {t('teamSpaces.addMemberBtn')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <ModalFooter className="justify-end">
        <button
          type="button"
          onClick={closeModal}
          className="wb-secondary-btn h-8 px-4 rounded-ctl text-[12.5px]"
        >
          {t('common.close')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
