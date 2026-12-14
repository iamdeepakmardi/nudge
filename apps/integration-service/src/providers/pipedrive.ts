import type { AiCompletePayload } from "../types.js";

export async function pushToPipedrive(payload: AiCompletePayload): Promise<boolean> {
  const apiToken = payload.pipedriveApiToken;
  if (!apiToken) return false;

  const htmlParts = [
    `<h3>Motivecho Meeting Notes: ${payload.title ?? payload.meetingId}</h3>`,
    payload.summary ? `<p><strong>Summary:</strong> ${payload.summary}</p>` : "",
    payload.decisions?.length
      ? `<p><strong>Decisions:</strong></p><ul>${payload.decisions.map((d) => `<li>${d}</li>`).join("")}</ul>`
      : "",
    payload.actionItems?.length
      ? `<p><strong>Action Items:</strong></p><ul>${payload.actionItems
          .map((a) => `<li><strong>${a.owner ?? "Unassigned"}:</strong> ${a.task ?? ""}</li>`)
          .join("")}</ul>`
      : "",
  ].filter(Boolean);

  const body: Record<string, unknown> = {
    content: htmlParts.join(""),
  };
  if (payload.pipedriveDealId && /^\d+$/.test(payload.pipedriveDealId.trim())) {
    body.deal_id = Number(payload.pipedriveDealId.trim());
  }

  const resp = await fetch(
    `https://api.pipedrive.com/v1/notes?api_token=${encodeURIComponent(apiToken)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    }
  );

  return resp.ok;
}
