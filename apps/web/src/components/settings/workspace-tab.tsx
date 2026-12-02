"use client";

import { useState } from "react";
import { useWorkspace } from "@/components/workspace-context";
import {
  useCreateWorkspace,
  useDeleteWorkspace,
  useInviteMember,
  useRemoveMember,
  useRenameWorkspace,
  useRevokeInvite,
  useUpdateMemberRole,
} from "@/hooks/use-workspaces";
import { ApiError } from "@/lib/api";
import { Spinner } from "@/components/ui/ui";
import { SETTINGS_INPUT_CLASS } from "./types";

interface WorkspaceTabProps {
  onStatus: (msg: string) => void;
}

export function WorkspaceSettingsTab({ onStatus }: WorkspaceTabProps) {
  const {
    workspaces,
    activeWorkspace,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeRole,
  } = useWorkspace();

  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [renameWorkspaceName, setRenameWorkspaceName] = useState<string | null>(null);
  const [confirmDeleteWs, setConfirmDeleteWs] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member" | "viewer">("member");
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);

  const createWorkspaceMutation = useCreateWorkspace();
  const renameWorkspaceMutation = useRenameWorkspace();
  const deleteWorkspaceMutation = useDeleteWorkspace();
  const inviteMemberMutation = useInviteMember();
  const revokeInviteMutation = useRevokeInvite();
  const updateMemberRoleMutation = useUpdateMemberRole(activeWorkspaceId);
  const removeMemberMutation = useRemoveMember(activeWorkspaceId);

  const creatingWs = createWorkspaceMutation.isPending;
  const renamingWs = renameWorkspaceMutation.isPending;
  const deletingWs = deleteWorkspaceMutation.isPending;
  const invitingMember = inviteMemberMutation.isPending;
  const workspaceBusy = creatingWs || renamingWs || deletingWs;

  const primaryWorkspace = activeWorkspace;
  const canManageWorkspace = activeRole === "owner" || activeRole === "admin";
  const ownedWorkspacesCount = workspaces.filter((w) => w.currentUserRole === "owner").length;

  async function createWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    try {
      const data = await createWorkspaceMutation.mutateAsync({ name: newWorkspaceName.trim() });
      if (data.workspace?.id) {
        setNewWorkspaceName("");
        setActiveWorkspaceId(data.workspace.id);
        onStatus(`Workspace "${data.workspace.name}" created.`);
      }
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to create workspace.");
    }
  }

  async function renameWorkspace(e: React.FormEvent) {
    e.preventDefault();
    const nextName = (renameWorkspaceName ?? activeWorkspace?.name ?? "").trim();
    if (!activeWorkspaceId || !nextName) return;
    try {
      await renameWorkspaceMutation.mutateAsync({ workspaceId: activeWorkspaceId, name: nextName });
      setRenameWorkspaceName(null);
      onStatus("Workspace renamed.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to rename workspace.");
    }
  }

  async function deleteWorkspace() {
    if (!activeWorkspaceId) return;
    try {
      await deleteWorkspaceMutation.mutateAsync(activeWorkspaceId);
      setConfirmDeleteWs(false);
      onStatus("Workspace deleted.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to delete workspace.");
    }
  }

  async function inviteMember(e: React.FormEvent) {
    e.preventDefault();
    try {
      const data = await inviteMemberMutation.mutateAsync({
        email: inviteEmail,
        role: inviteRole,
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
      });
      setInviteEmail("");
      onStatus(
        data.pending
          ? `Invitation sent to ${data.invite?.email ?? inviteEmail}.`
          : "Workspace member added."
      );
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to add member.");
    }
  }

  async function revokeInvite(inviteId: string) {
    setRevokingInviteId(inviteId);
    try {
      await revokeInviteMutation.mutateAsync(inviteId);
      onStatus("Invitation revoked.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to revoke invitation.");
    } finally {
      setRevokingInviteId(null);
    }
  }

  async function updateMemberRole(memberId: string, role: "admin" | "member" | "viewer") {
    setUpdatingMemberId(memberId);
    try {
      await updateMemberRoleMutation.mutateAsync({ memberId, role });
      onStatus("Member role updated.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to update member role.");
    } finally {
      setUpdatingMemberId(null);
    }
  }

  async function removeMember(memberId: string) {
    setRemovingMemberId(memberId);
    try {
      await removeMemberMutation.mutateAsync(memberId);
      onStatus("Member removed.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to remove member.");
    } finally {
      setRemovingMemberId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-stone-900">Workspaces</h2>
            <p className="text-xs text-stone-500">Create, switch, rename, or delete workspaces</p>
          </div>
          {workspaces.length > 0 && (
            <select
              value={activeWorkspaceId ?? ""}
              onChange={(e) => {
                setActiveWorkspaceId(e.target.value);
                setRenameWorkspaceName(null);
                setConfirmDeleteWs(false);
              }}
              aria-label="Select workspace"
              className={SETTINGS_INPUT_CLASS}
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.currentUserRole ?? "member"})
                </option>
              ))}
            </select>
          )}
        </div>

        <form onSubmit={createWorkspace} className="flex flex-wrap gap-2">
          <input
            type="text"
            required
            value={newWorkspaceName}
            onChange={(e) => setNewWorkspaceName(e.target.value)}
            placeholder="New workspace name..."
            className={`flex-1 min-w-50 ${SETTINGS_INPUT_CLASS}`}
          />
          <button
            type="submit"
            disabled={workspaceBusy}
            className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            {creatingWs && <Spinner />}
            {creatingWs ? "Creating..." : "Create Workspace"}
          </button>
        </form>

        {primaryWorkspace && canManageWorkspace && (
          <div className="pt-3 border-t border-stone-200 space-y-3">
            <form onSubmit={renameWorkspace} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                value={renameWorkspaceName ?? primaryWorkspace.name}
                onChange={(e) => setRenameWorkspaceName(e.target.value)}
                placeholder="Workspace name"
                className={`flex-1 min-w-50 ${SETTINGS_INPUT_CLASS}`}
              />
              <button
                type="submit"
                disabled={workspaceBusy}
                className="inline-flex items-center gap-2 bg-stone-100 hover:bg-stone-200 border border-stone-200 disabled:opacity-50 text-stone-800 font-medium text-sm px-4 py-2 rounded-lg cursor-pointer"
              >
                {renamingWs && <Spinner />}
                {renamingWs ? "Renaming..." : "Rename"}
              </button>
            </form>

            {activeRole === "owner" && (
              <div>
                {confirmDeleteWs ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-red-700 font-medium">
                      Permanently delete &ldquo;{primaryWorkspace.name}&rdquo; and all its meetings?
                    </span>
                    <button
                      type="button"
                      onClick={() => void deleteWorkspace()}
                      disabled={workspaceBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium cursor-pointer"
                    >
                      {deletingWs && <Spinner className="h-3 w-3" />}
                      {deletingWs ? "Deleting..." : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteWs(false)}
                      className="px-3 py-1.5 rounded-lg bg-stone-100 text-stone-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={ownedWorkspacesCount <= 1}
                    onClick={() => setConfirmDeleteWs(true)}
                    title={
                      ownedWorkspacesCount <= 1
                        ? "Cannot delete your only owned workspace"
                        : "Delete workspace"
                    }
                    className="text-xs font-medium text-red-600 hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                  >
                    Delete this workspace
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {primaryWorkspace && (
        <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-4">
          <div>
            <h2 className="font-semibold text-stone-900">
              {primaryWorkspace.name} — Team &amp; RBAC
            </h2>
            <p className="text-xs text-stone-500">
              Owner: {primaryWorkspace.owner.name} ({primaryWorkspace.owner.email})
            </p>
          </div>
          {canManageWorkspace && (
            <form onSubmit={inviteMember} className="flex flex-wrap gap-2">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com"
                className={`flex-1 min-w-50 ${SETTINGS_INPUT_CLASS}`}
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as "admin" | "member" | "viewer")}
                className={SETTINGS_INPUT_CLASS}
              >
                <option value="admin">Admin</option>
                <option value="member">Member</option>
                <option value="viewer">Viewer</option>
              </select>
              <button
                type="submit"
                disabled={invitingMember}
                className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
              >
                {invitingMember && <Spinner />}
                {invitingMember ? "Inviting..." : "Invite Member"}
              </button>
            </form>
          )}
          {primaryWorkspace.members.length > 0 && (
            <div className="space-y-2">
              {primaryWorkspace.members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 text-sm bg-stone-50/80 border border-stone-200/80 rounded-xl px-3.5 py-2.5"
                >
                  <div>
                    <span className="font-medium text-stone-900">{m.user.name}</span>{" "}
                    <span className="text-xs text-stone-500">({m.user.email})</span>
                  </div>
                  {canManageWorkspace ? (
                    <div className="flex items-center gap-2">
                      <select
                        value={m.role}
                        disabled={updatingMemberId === m.id || removingMemberId === m.id}
                        onChange={(e) =>
                          void updateMemberRole(
                            m.id,
                            e.target.value as "admin" | "member" | "viewer"
                          )
                        }
                        className="px-2.5 py-1 bg-white border border-stone-200 rounded-lg text-xs text-stone-800 disabled:opacity-50"
                      >
                        <option value="admin">admin</option>
                        <option value="member">member</option>
                        <option value="viewer">viewer</option>
                      </select>
                      <button
                        onClick={() => void removeMember(m.id)}
                        disabled={removingMemberId === m.id || updatingMemberId === m.id}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {removingMemberId === m.id && <Spinner className="h-3 w-3" />}
                        {removingMemberId === m.id ? "Removing..." : "Remove"}
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-stone-500 capitalize">{m.role}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {primaryWorkspace.invites && primaryWorkspace.invites.length > 0 && (
            <div className="pt-3 border-t border-stone-200 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                Pending Invitations
              </h3>
              {primaryWorkspace.invites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-2 text-xs bg-stone-50/80 border border-stone-200/80 rounded-xl px-3.5 py-2.5"
                >
                  <div>
                    <span className="text-stone-800 font-medium">{inv.email}</span>{" "}
                    <span className="text-stone-500 capitalize">({inv.role})</span>
                  </div>
                  <button
                    onClick={() => void revokeInvite(inv.id)}
                    disabled={revokingInviteId === inv.id}
                    className="inline-flex items-center gap-1 text-red-600 font-medium hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {revokingInviteId === inv.id && <Spinner className="h-3 w-3" />}
                    {revokingInviteId === inv.id ? "Revoking..." : "Revoke"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
