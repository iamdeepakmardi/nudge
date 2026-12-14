import test from "node:test";
import assert from "node:assert/strict";

process.env.INTEGRATION_ENCRYPTION_KEY =
  process.env.INTEGRATION_ENCRYPTION_KEY || "test-integration-encryption-key-32ch";

const {
  prisma,
  WORKSPACE_ROLE_RANK,
  resolveWorkspaceAccess,
  resolveMeetingAccess,
  encryptSecret,
  decryptSecret,
} = await import("../src/index.js");

test("WORKSPACE_ROLE_RANK orders viewer < member < admin < owner", () => {
  assert.ok(WORKSPACE_ROLE_RANK.viewer < WORKSPACE_ROLE_RANK.member);
  assert.ok(WORKSPACE_ROLE_RANK.member < WORKSPACE_ROLE_RANK.admin);
  assert.ok(WORKSPACE_ROLE_RANK.admin < WORKSPACE_ROLE_RANK.owner);
});

test("resolveWorkspaceAccess grants owner access regardless of members array", async () => {
  const origFindFirst = prisma.workspace.findFirst;
  prisma.workspace.findFirst = async () => ({
    id: "ws-1",
    ownerId: "u-owner",
    members: [],
  });
  try {
    const access = await resolveWorkspaceAccess("u-owner", "ws-1", "admin");
    assert.deepEqual(access, {
      workspaceId: "ws-1",
      userId: "u-owner",
      role: "owner",
    });
  } finally {
    prisma.workspace.findFirst = origFindFirst;
  }
});

test("resolveWorkspaceAccess enforces minRole for members", async () => {
  const origFindFirst = prisma.workspace.findFirst;
  prisma.workspace.findFirst = async () => ({
    id: "ws-1",
    ownerId: "u-owner",
    members: [{ role: "viewer" }],
  });
  try {
    const denied = await resolveWorkspaceAccess("u-viewer", "ws-1", "member");
    assert.equal(denied, null);

    const allowed = await resolveWorkspaceAccess("u-viewer", "ws-1", "viewer");
    assert.deepEqual(allowed, {
      workspaceId: "ws-1",
      userId: "u-viewer",
      role: "viewer",
    });
  } finally {
    prisma.workspace.findFirst = origFindFirst;
  }
});

test("resolveMeetingAccess resolves workspace role from meeting", async () => {
  const origFindFirst = prisma.meeting.findFirst;
  prisma.meeting.findFirst = async () => ({
    id: "m-1",
    workspaceId: "ws-1",
    workspace: {
      ownerId: "u-owner",
      members: [{ role: "member" }],
    },
  });
  try {
    const denied = await resolveMeetingAccess("u-member", "m-1", "admin");
    assert.equal(denied, null);

    const allowed = await resolveMeetingAccess("u-member", "m-1", "member");
    assert.deepEqual(allowed, {
      meetingId: "m-1",
      workspaceId: "ws-1",
      userId: "u-member",
      role: "member",
    });
  } finally {
    prisma.meeting.findFirst = origFindFirst;
  }
});

test("encryptSecret and decryptSecret round-trip and preserve legacy plaintext", () => {
  const secret = "https://hooks.slack.com/services/T00/B00/XXX";
  const encrypted = encryptSecret(secret);
  assert.ok(encrypted.startsWith("v1:"));
  assert.notEqual(encrypted, secret);
  assert.equal(decryptSecret(encrypted), secret);
  assert.equal(decryptSecret("legacy-plaintext"), "legacy-plaintext");
});
