import { env } from "../config/env.js";
import type { AiCompletePayload } from "../types.js";

export async function pushToNotion(payload: AiCompletePayload): Promise<boolean> {
  const apiKey = payload.notionApiKey ?? env.NOTION_API_KEY;
  const databaseId = payload.notionDatabaseId ?? env.NOTION_DATABASE_ID;
  if (!apiKey || !databaseId) return false;

  const resp = await fetch("https://api.notion.com/v1/pages", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Notion-Version": "2022-06-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      parent: { database_id: databaseId },
      properties: {
        Name: {
          title: [{ text: { content: payload.title ?? `Meeting ${payload.meetingId}` } }],
        },
      },
      children: [
        {
          object: "block",
          type: "paragraph",
          paragraph: {
            rich_text: [{ type: "text", text: { content: payload.summary ?? "Summary ready in Nudge." } }],
          },
        },
      ],
    }),
  });
  return resp.ok;
}
