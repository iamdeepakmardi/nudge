import type { AiCompletePayload } from "../types.js";

export async function pushToHubSpot(payload: AiCompletePayload): Promise<boolean> {
  const token = payload.hubspotAccessToken ?? process.env.HUBSPOT_ACCESS_TOKEN;
  if (!token) {
    return false;
  }

  const noteBody = [
    `Meeting: ${payload.title ?? payload.meetingId}`,
    payload.summary ? `\nSummary:\n${payload.summary}` : "",
    payload.decisions?.length
      ? `\nDecisions:\n${payload.decisions.map((d) => `- ${d}`).join("\n")}`
      : "",
    payload.actionItems?.length
      ? `\nAction Items:\n${payload.actionItems
          .map((a) => `- [${a.owner ?? "Unassigned"}] ${a.task ?? ""} (${a.deadline ?? "TBD"})`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const body: Record<string, unknown> = {
    properties: {
      hs_timestamp: new Date().toISOString(),
      hs_note_body: noteBody,
    },
  };
  if (payload.hubspotDealId) {
    body.associations = [
      {
        to: { id: payload.hubspotDealId },
        types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 214 }],
      },
    ];
  }

  const res = await fetch("https://api.hubapi.com/crm/v3/objects/notes", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });

  return res.ok;
}
