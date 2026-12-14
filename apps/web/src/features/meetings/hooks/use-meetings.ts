import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { meetingsApi, seriesApi, type ListMeetingsParams } from "../api";
import { queryKeys } from "@/lib/query-keys";

export function useMeetings(params: ListMeetingsParams) {
  return useQuery({
    queryKey: queryKeys.meetings.list(params),
    queryFn: () => meetingsApi.list(params),
  });
}

export function useMeetingSearch(params: Omit<ListMeetingsParams, "page" | "limit">) {
  const q = params.q?.trim() ?? "";
  return useQuery({
    queryKey: queryKeys.meetings.search(params),
    queryFn: () => meetingsApi.search(params),
    enabled: q.length >= 2,
  });
}

export function useMeetingDetail(meetingId: string) {
  return useQuery({
    queryKey: queryKeys.meetings.detail(meetingId),
    queryFn: () => meetingsApi.get(meetingId),
    enabled: Boolean(meetingId),
  });
}

export function useMeetingTranscript(meetingId: string) {
  return useQuery({
    queryKey: queryKeys.meetings.transcript(meetingId),
    queryFn: () => meetingsApi.getTranscript(meetingId),
    enabled: Boolean(meetingId),
  });
}

export function useCreateMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: meetingsApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.all }),
  });
}

export function useUpdateMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ meetingId, title }: { meetingId: string; title: string }) =>
      meetingsApi.update(meetingId, { title }),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.all });
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(variables.meetingId) });
    },
  });
}

export function useDeleteMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: meetingsApi.delete,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.all }),
  });
}

export function useAnalyzeMeeting(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (templateKey?: string) => meetingsApi.analyze(meetingId, templateKey),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) }),
  });
}

export function useTranscribeUpload(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { mode: "upload"; audioBase64: string; filename: string }) =>
      meetingsApi.transcribeUpload(meetingId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetings.transcript(meetingId) });
    },
  });
}

export function useJoinBot(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => meetingsApi.joinBot(meetingId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) }),
  });
}

export function useLeaveBot(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => meetingsApi.leaveBot(meetingId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) }),
  });
}

export function useCreateActionItem(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      task: string;
      assigneeId: string | null;
      ownerName: string;
      deadline?: string;
    }) => meetingsApi.createActionItem(meetingId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) }),
  });
}

export function useUpdateActionItem(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      itemId,
      ...payload
    }: {
      itemId: string;
      done?: boolean;
      task?: string;
      assigneeId?: string | null;
      ownerName?: string;
      deadline?: string | null;
    }) => meetingsApi.updateActionItem(meetingId, itemId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) }),
  });
}

export function useDeleteActionItem(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => meetingsApi.deleteActionItem(meetingId, itemId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) }),
  });
}

export function useUpdateTranscriptSegment(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ segmentId, text }: { segmentId: string; text: string }) =>
      meetingsApi.updateTranscriptSegment(meetingId, segmentId, { text }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.meetings.transcript(meetingId) }),
  });
}

export function useRenameSpeaker(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { oldSpeaker: string; newSpeaker: string }) =>
      meetingsApi.renameSpeaker(meetingId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.transcript(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) });
    },
  });
}

export function useCreateSeries(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: seriesApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetings.all });
    },
  });
}

export function useUpdateSeries(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      seriesId,
      ...payload
    }: {
      seriesId: string;
      title?: string;
      meetingUrl?: string;
      daysOfWeek?: number[];
      timeOfDay?: string;
      timezone?: string;
      autoJoin?: boolean;
      active?: boolean;
    }) => seriesApi.update(seriesId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) });
    },
  });
}

export function useDeleteSeries(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (seriesId: string) => seriesApi.delete(seriesId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetings.all });
    },
  });
}

export function useCreateSeriesOccurrence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seriesId, title }: { seriesId: string; title?: string }) =>
      seriesApi.createOccurrence(seriesId, title ? { title } : undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.all });
    },
  });
}

export function useMarkCarriedOverDone(currentMeetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sourceMeetingId, itemId }: { sourceMeetingId: string; itemId: string }) =>
      meetingsApi.updateActionItem(sourceMeetingId, itemId, { done: true }),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(currentMeetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetings.detail(variables.sourceMeetingId) });
    },
  });
}
