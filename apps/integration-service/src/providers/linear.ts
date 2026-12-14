import type { AiCompletePayload } from "../types.js";

export async function pushToLinear(payload: AiCompletePayload): Promise<boolean> {
  const apiKey = payload.linearApiKey;
  const teamId = payload.linearTeamId;
  if (!apiKey || !teamId) return false;

  const items = payload.actionItems?.length
    ? payload.actionItems
    : [{ task: `Review meeting notes: ${payload.title ?? payload.meetingId}`, owner: "Team" }];

  const query = `
    mutation IssueCreate($input: IssueCreateInput!) {
      issueCreate(input: $input) {
        success
      }
    }
  `;

  const results = await Promise.all(
    items.map(async (item) => {
      const title = item.task?.trim() || `Action item from ${payload.title ?? payload.meetingId}`;
      const descriptionParts = [
        `Meeting: ${payload.title ?? payload.meetingId}`,
        item.owner ? `Owner: ${item.owner}` : null,
        item.deadline ? `Deadline: ${item.deadline}` : null,
        payload.summary ? `\nSummary:\n${payload.summary}` : null,
      ].filter(Boolean);

      const resp = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: apiKey,
        },
        body: JSON.stringify({
          query,
          variables: {
            input: {
              teamId,
              title: title.slice(0, 240),
              description: descriptionParts.join("\n"),
            },
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) return false;
      const body = (await resp.json()) as { data?: { issueCreate?: { success?: boolean } } };
      return Boolean(body.data?.issueCreate?.success);
    })
  );

  return results.some(Boolean);
}
