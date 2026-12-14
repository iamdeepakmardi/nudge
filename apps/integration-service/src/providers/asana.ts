import type { AiCompletePayload } from "../types.js";

export async function pushToAsana(payload: AiCompletePayload): Promise<boolean> {
  const token = payload.asanaAccessToken;
  const projectGid = payload.asanaProjectGid;
  if (!token || !projectGid) return false;

  const items = payload.actionItems?.length
    ? payload.actionItems
    : [{ task: `Review meeting notes: ${payload.title ?? payload.meetingId}`, owner: "Team" }];

  const results = await Promise.all(
    items.map(async (item) => {
      const name = item.task?.trim() || `Action item from ${payload.title ?? payload.meetingId}`;
      const notes = [
        `Meeting: ${payload.title ?? payload.meetingId}`,
        item.owner ? `Owner: ${item.owner}` : null,
        item.deadline ? `Deadline: ${item.deadline}` : null,
        payload.summary ? `\nSummary:\n${payload.summary}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      const resp = await fetch("https://app.asana.com/api/1.0/tasks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          data: {
            name: name.slice(0, 250),
            notes,
            projects: [projectGid],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      return resp.ok;
    })
  );

  return results.some(Boolean);
}
