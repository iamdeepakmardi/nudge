import type { AiCompletePayload } from "../types.js";

export async function pushToSalesforce(payload: AiCompletePayload): Promise<boolean> {
  const instanceUrl = payload.salesforceInstanceUrl?.replace(/\/+$/, "");
  const token = payload.salesforceAccessToken;
  if (!instanceUrl || !token) return false;

  const lines = [
    `Meeting: ${payload.title ?? payload.meetingId}`,
    payload.summary ? `\nSummary:\n${payload.summary}` : null,
    payload.decisions?.length
      ? `\nDecisions:\n${payload.decisions.map((d) => `- ${d}`).join("\n")}`
      : null,
    payload.actionItems?.length
      ? `\nAction Items:\n${payload.actionItems
          .map((a) => `- [${a.owner ?? "Unassigned"}] ${a.task ?? ""}`)
          .join("\n")}`
      : null,
  ].filter(Boolean);

  const resp = await fetch(`${instanceUrl}/services/data/v60.0/sobjects/Task`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      Subject: `Motivecho Notes: ${payload.title ?? payload.meetingId}`.slice(0, 255),
      Description: lines.join("\n"),
      Status: "Completed",
      Priority: "Normal",
    }),
    signal: AbortSignal.timeout(10_000),
  });

  return resp.ok;
}
