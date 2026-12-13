import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { workspacesApi } from "../api";
import { queryKeys } from "@/lib/query-keys";

export function useWorkspacesQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.workspaces.all,
    queryFn: () => workspacesApi.list(),
    enabled,
  });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: workspacesApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useRenameWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, name }: { workspaceId: string; name: string }) =>
      workspacesApi.rename(workspaceId, { name }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useUpdateWorkspaceSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      workspaceId,
      ...payload
    }: {
      workspaceId: string;
      autoJoinRule?: "all" | "external_only" | "manual";
      botName?: string | null;
      botConsentMessage?: string | null;
    }) => workspacesApi.updateSettings(workspaceId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useDeleteWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: workspacesApi.delete,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useInviteMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: workspacesApi.inviteMember,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: workspacesApi.revokeInvite,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useUpdateMemberRole(workspaceId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: "admin" | "member" | "viewer" }) =>
      workspacesApi.updateMemberRole(memberId, role, workspaceId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useRemoveMember(workspaceId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) => workspacesApi.removeMember(memberId, workspaceId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });
}

export function useWorkspaceActionItems(
  workspaceId: string | null | undefined,
  params: { status?: "all" | "open" | "done"; q?: string } = {}
) {
  const status = params.status ?? "all";
  const q = params.q ?? "";
  return useQuery({
    queryKey: queryKeys.workspaces.actionItems(workspaceId ?? "", status, q),
    queryFn: () => workspacesApi.listActionItems(workspaceId!, { status, q }),
    enabled: Boolean(workspaceId),
  });
}

export function useWorkspaceAnalytics(workspaceId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.workspaces.analytics(workspaceId ?? ""),
    queryFn: () => workspacesApi.getAnalytics(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useAskWorkspaceQA(workspaceId: string | null | undefined) {
  return useMutation({
    mutationFn: (question: string) => workspacesApi.askQA(workspaceId!, question),
  });
}
