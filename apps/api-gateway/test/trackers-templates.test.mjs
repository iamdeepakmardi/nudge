import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret-key-at-least-32-chars!!";
process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://user:pass@localhost:5432/test";

const { SUMMARY_TEMPLATE_PRESETS, resolveTemplatePrompt } = await import(
  "../dist/modules/workspaces/templates.presets.js"
);
const { CreateTrackerSchema, CreateTemplateSchema } = await import(
  "../dist/modules/workspaces/workspaces.schema.js"
);

test("SUMMARY_TEMPLATE_PRESETS includes built-in presets and resolveTemplatePrompt resolves preset and custom prompts", () => {
  const keys = SUMMARY_TEMPLATE_PRESETS.map((p) => p.id);
  assert.ok(keys.includes("general"));
  assert.ok(keys.includes("sales_meddic"));
  assert.ok(keys.includes("standup"));
  assert.ok(keys.includes("one_on_one"));
  assert.ok(keys.includes("interview"));

  const meddicPrompt = resolveTemplatePrompt("sales_meddic", []);
  assert.ok(meddicPrompt && meddicPrompt.includes("MEDDIC"));

  const customPrompt = resolveTemplatePrompt("custom-uuid-1", [
    { id: "custom-uuid-1", prompt: "Focus on incident root cause and SLA." },
  ]);
  assert.equal(customPrompt, "Focus on incident root cause and SLA.");

  assert.equal(resolveTemplatePrompt("general", []), undefined);
});

test("CreateTrackerSchema and CreateTemplateSchema validate inputs", () => {
  assert.equal(
    CreateTrackerSchema.safeParse({
      name: "Pricing",
      keywords: ["discount", "budget"],
      color: "#f97316",
    }).success,
    true
  );
  assert.equal(CreateTrackerSchema.safeParse({ name: "", keywords: [] }).success, false);

  assert.equal(
    CreateTemplateSchema.safeParse({
      name: "Postmortem",
      description: "Incident review",
      prompt: "Extract root cause, timeline, and remediation.",
    }).success,
    true
  );
  assert.equal(CreateTemplateSchema.safeParse({ name: "Empty", prompt: "" }).success, false);
});
