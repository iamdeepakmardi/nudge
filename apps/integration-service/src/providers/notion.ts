import { env } from "../config/env.js";
import type { AiCompletePayload } from "../types.js";

function toNotionRichText(text: string): Array<{ type: "text"; text: { content: string } }> {
  const MAX_LEN = 2000;
  if (text.length <= MAX_LEN) {
    return [{ type: "text", text: { content: text } }];
  }
  const chunks: Array<{ type: "text"; text: { content: string } }> = [];
  for (let i = 0; i < text.length; i += MAX_LEN) {
    chunks.push({ type: "text", text: { content: text.slice(i, i + MAX_LEN) } });
  }
  return chunks;
}

export async function pushToNotion(payload: AiCompletePayload): Promise<boolean> {
  const apiKey = payload.notionApiKey ?? env.NOTION_API_KEY;
  const databaseId = payload.notionDatabaseId ?? env.NOTION_DATABASE_ID;
  if (!apiKey || !databaseId) return false;

  const children: Array<Record<string, unknown>> = [
    {
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [{ type: "text", text: { content: "Summary" } }],
      },
    },
    {
      object: "block",
      type: "paragraph",
      paragraph: {
        rich_text: toNotionRichText(payload.summary ?? "Summary ready in Nudge."),
      },
    },
  ];

  if (payload.decisions?.length) {
    children.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [{ type: "text", text: { content: "Key Decisions" } }],
      },
    });
    for (const decision of payload.decisions) {
      children.push({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: {
          rich_text: [{ type: "text", text: { content: decision } }],
        },
      });
    }
  }

  if (payload.actionItems?.length) {
    children.push({
      object: "block",
      type: "heading_2",
      heading_2: {
        rich_text: [{ type: "text", text: { content: "Action Items" } }],
      },
    });
    for (const item of payload.actionItems) {
      const label = `[${item.owner ?? "Unassigned"}] ${item.task ?? ""}${
        item.deadline ? ` (${item.deadline})` : ""
      }`;
      children.push({
        object: "block",
        type: "to_do",
        to_do: {
          rich_text: [{ type: "text", text: { content: label } }],
          checked: false,
        },
      });
    }
  }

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
      children,
    }),
  });
  return resp.ok;
}
