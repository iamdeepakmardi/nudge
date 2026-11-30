"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export type WorkspaceRole = "owner" | "admin" | "member" | "viewer";

export interface WorkspaceMemberInfo {
  id: string;
  role: WorkspaceRole;
  user: { id: string; name: string; email: string };
}

export interface WorkspaceInviteInfo {
  id: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: string;
  createdAt: string;
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  ownerId: string;
  owner: { id: string; name: string; email: string };
  members: WorkspaceMemberInfo[];
  invites?: WorkspaceInviteInfo[];
  currentUserRole?: WorkspaceRole;
}

interface WorkspaceContextValue {
  workspaces: WorkspaceInfo[];
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string) => void;
  activeWorkspace: WorkspaceInfo | null;
  activeRole: WorkspaceRole | null;
  refreshWorkspaces: () => Promise<void>;
  loading: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  workspaces: [],
  activeWorkspaceId: null,
  setActiveWorkspaceId: () => {},
  activeWorkspace: null,
  activeRole: null,
  refreshWorkspaces: async () => {},
  loading: true,
});

const STORAGE_KEY = "nudge_active_workspace_id";

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshWorkspaces = useCallback(async () => {
    try {
      const res = await apiFetch("/api/workspaces");
      if (!res.ok) return;
      const data = await res.json();
      const list: WorkspaceInfo[] = Array.isArray(data?.workspaces) ? data.workspaces : [];
      setWorkspaces(list);

      const stored = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      const validStored = list.find((w) => w.id === stored)?.id ?? null;
      const nextId = validStored ?? list[0]?.id ?? null;
      setActiveWorkspaceIdState(nextId);
      if (nextId && typeof window !== "undefined") {
        localStorage.setItem(STORAGE_KEY, nextId);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaces();
  }, [refreshWorkspaces]);

  function setActiveWorkspaceId(id: string) {
    setActiveWorkspaceIdState(id);
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, id);
    }
  }

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;
  const activeRole = activeWorkspace?.currentUserRole ?? null;

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces,
        activeWorkspaceId: activeWorkspace?.id ?? null,
        setActiveWorkspaceId,
        activeWorkspace,
        activeRole,
        refreshWorkspaces,
        loading,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
