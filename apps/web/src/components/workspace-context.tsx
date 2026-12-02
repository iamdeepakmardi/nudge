"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { useWorkspacesQuery } from "@/hooks/use-workspaces";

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
  autoJoinRule?: "all" | "external_only" | "manual";
  botName?: string | null;
  botConsentMessage?: string | null;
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
  const { data, isLoading, refetch } = useWorkspacesQuery();
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null
  );

  const workspaces = data?.workspaces ?? [];
  const activeWorkspace =
    workspaces.find((w) => w.id === selectedId) ?? workspaces[0] ?? null;
  const activeWorkspaceId = activeWorkspace?.id ?? null;
  const activeRole = activeWorkspace?.currentUserRole ?? null;

  const setActiveWorkspaceId = useCallback((id: string) => {
    setSelectedId(id);
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, id);
    }
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces,
        activeWorkspaceId,
        setActiveWorkspaceId,
        activeWorkspace,
        activeRole,
        refreshWorkspaces,
        loading: isLoading,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
