"use client";

import { useState } from "react";
import { useWorkspace } from "@/components/workspace-context";
import { apiFetch } from "@/lib/api";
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
    refreshWorkspaces,
  } = useWorkspace();

  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [renameWorkspaceName, setRenameWorkspaceName] = useState<string | null>(null);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [confirmDeleteWs, setConfirmDeleteWs] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member" | "viewer">("member");

  const primaryWorkspace = activeWorkspace;
  const canManageWorkspace = activeRole === "owner" || activeRole === "admin";
  const ownedWorkspacesCount = workspaces.filter((w) => w.currentUserRole === "owner").length;

  async function createWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setWorkspaceBusy(true);
    try {
      const res = await apiFetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWorkspaceName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.workspace?.id) {
        setNewWorkspaceName("");
        await refreshWorkspaces();
        setActiveWorkspaceId(data.workspace.id);
        onStatus(`Workspace "${data.workspace.name}" created.`);
      } else {
        onStatus(data.error ?? "Failed to create workspace.");
      }
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function renameWorkspace(e: React.FormEvent) {
    e.preventDefault();
    const nextName = (renameWorkspaceName ?? activeWorkspace?.name ?? "").trim();
    if (!activeWorkspaceId || !nextName) return;
    setWorkspaceBusy(true);
    try {
      const res = await apiFetch(`/api/workspaces/${activeWorkspaceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nextName }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setRenameWorkspaceName(null);
        await refreshWorkspaces();
        onStatus("Workspace renamed.");
      } else {
        onStatus(data.error ?? "Failed to rename workspace.");
      }
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function deleteWorkspace() {
    if (!activeWorkspaceId) return;
    setWorkspaceBusy(true);
    try {
      const res = await apiFetch(`/api/workspaces/${activeWorkspaceId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setConfirmDeleteWs(false);
        await refreshWorkspaces();
        onStatus("Workspace deleted.");
      } else {
        onStatus(data.error ?? "Failed to delete workspace.");
      }
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function inviteMember(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/workspaces/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: inviteEmail,
        role: inviteRole,
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setInviteEmail("");
      onStatus(
        data.pending
          ? `Invitation sent to ${data.invite?.email ?? inviteEmail}.`
          : "Workspace member added."
      );
      await refreshWorkspaces();
    } else {
      onStatus(data.error ?? "Failed to add member.");
    }
  }

  async function revokeInvite(inviteId: string) {
    const res = await apiFetch(`/api/workspaces/invites/${inviteId}`, { method: "DELETE" });
    if (res.ok) {
      onStatus("Invitation revoked.");
      await refreshWorkspaces();
    }
  }

  async function updateMemberRole(memberId: string, role: "admin" | "member" | "viewer") {
    const wsQuery = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
    const res = await apiFetch(`/api/workspaces/members/${memberId}${wsQuery}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (res.ok) await refreshWorkspaces();
  }

  async function removeMember(memberId: string) {
    const wsQuery = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
    const res = await apiFetch(`/api/workspaces/members/${memberId}${wsQuery}`, {
      method: "DELETE",
    });
    if (res.ok) await refreshWorkspaces();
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
            className="bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            Create Workspace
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
                className="bg-stone-100 hover:bg-stone-200 border border-stone-200 disabled:opacity-50 text-stone-800 font-medium text-sm px-4 py-2 rounded-lg cursor-pointer"
              >
                Rename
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
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                    >
                      Confirm Delete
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
                className="bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
              >
                Invite Member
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
                        onChange={(e) =>
                          void updateMemberRole(
                            m.id,
                            e.target.value as "admin" | "member" | "viewer"
                          )
                        }
                        className="px-2.5 py-1 bg-white border border-stone-200 rounded-lg text-xs text-stone-800"
                      >
                        <option value="admin">admin</option>
                        <option value="member">member</option>
                        <option value="viewer">viewer</option>
                      </select>
                      <button
                        onClick={() => void removeMember(m.id)}
                        className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                      >
                        Remove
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
                    className="text-red-600 font-medium hover:underline cursor-pointer"
                  >
                    Revoke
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
