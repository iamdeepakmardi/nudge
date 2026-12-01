import { getRedisClient } from "../queues/meeting.queue.js";

const MEETING_DETAIL_TTL_SECONDS = 3600;

function meetingDetailKey(meetingId: string): string {
  return `meeting:detail:${meetingId}`;
}

export async function getCachedMeetingDetail<T>(meetingId: string): Promise<T | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(meetingDetailKey(meetingId));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setCachedMeetingDetail(meetingId: string, payload: unknown): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.set(meetingDetailKey(meetingId), JSON.stringify(payload), "EX", MEETING_DETAIL_TTL_SECONDS);
  } catch {
    // Non-fatal cache write failure
  }
}

export async function invalidateMeetingDetailCache(meetingId: string): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.del(meetingDetailKey(meetingId));
  } catch {
    // Non-fatal cache invalidation failure
  }
}
