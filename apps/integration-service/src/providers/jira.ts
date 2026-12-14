import type { AiCompletePayload } from "../types.js";

export async function pushToJira(payload: AiCompletePayload): Promise<boolean> {
  const baseUrl = payload.jiraBaseUrl?.replace(/\/+$/, "");
  const email = payload.jiraEmail;
  const apiToken = payload.jiraApiToken;
  const projectKey = payload.jiraProjectKey;
  if (!baseUrl || !email || !apiToken || !projectKey) return false;

  const auth = Buffer.from(`${email}:${apiToken}`).toString("base64");
  const items = payload.actionItems?.length
    ? payload.actionItems
    : [{ task: `Review meeting notes: ${payload.title ?? payload.meetingId}`, owner: "Team" }];

  const results = await Promise.all(
    items.map(async (item) => {
      const summary = item.task?.trim() || `Action item from ${payload.title ?? payload.meetingId}`;
      const descriptionText = [
        `Meeting: ${payload.title ?? payload.meetingId}`,
        item.owner ? `Owner: ${item.owner}` : null,
        item.deadline ? `Deadline: ${item.deadline}` : null,
        payload.summary ? `\nSummary:\n${payload.summary}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      const resp = await fetch(`${baseUrl}/rest/api/3/issue`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Basic ${auth}`,
        },
        body: JSON.stringify({
          fields: {
            project: { key: projectKey },
            summary: summary.slice(0, 250),
            issuetype: { name: "Task" },
            description: {
              type: "doc",
              version: 1,
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: descriptionText }],
                },
              ],
            },
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      return resp.ok;
    })
  );

  return results.some(Boolean);
}
