import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import {
  checkRateLimit,
  createOwnerToken,
  ensureCommunitySchema,
  getDatabaseConnectionString,
  hashOwnerToken,
  isCommunityId,
  jsonResponse,
  normalizeRemovalMessage,
  normalizeUpload,
  ownerTokenMatches,
} from "../lib/community.js";
import { POST as submitRemovalRequest } from "../api/community/removal-request.js";

const levelString = gzipSync(Buffer.from("1,1,2,0;1,2,3,4"))
  .toString("base64")
  .replace(/\+/g, "-")
  .replace(/\//g, "_")
  .replace(/=+$/, "");

test("normalizes valid community uploads and hashes level data", () => {
  const first = normalizeUpload({
    name: "  My   Level ",
    description: "A test level",
    author: "Player",
    levelString,
    songId: -1,
    songName: "Stereo Madness",
    length: 2,
  });
  const second = normalizeUpload({
    name: "My Level",
    levelString,
    songId: -1,
    length: 2,
  });

  assert.equal(first.error, undefined);
  assert.equal(first.value.levelName, "My Level");
  assert.equal(first.value.contentHash, second.value.contentHash);
  assert.match(first.value.id, /^[0-9a-f-]{36}$/);
});

test("rejects malformed or oversized level data", () => {
  assert.equal(
    normalizeUpload({
      name: "Bad",
      levelString: Buffer.from("this is not gzip compressed").toString("base64url"),
    }).error,
    "Level data is not a valid compressed level."
  );
  assert.equal(
    normalizeUpload({ name: "Bad", levelString: `${levelString}=`.repeat(60_000) }).error,
    "Level data is invalid or too large."
  );
});

test("accepts only UUID community level identifiers", () => {
  assert.equal(isCommunityId("43ba0e89-9942-4c54-a423-a0201d720724"), true);
  assert.equal(isCommunityId("1 OR 1=1"), false);
});

test("owner tokens are random, hashed for storage, and reject mismatches", () => {
  const first = createOwnerToken();
  const second = createOwnerToken();
  assert.notEqual(first.token, second.token);
  assert.equal(first.hash, hashOwnerToken(first.token));
  assert.equal(ownerTokenMatches(first.token, first.hash), true);
  assert.equal(ownerTokenMatches(second.token, first.hash), false);
  assert.equal(ownerTokenMatches("invalid-token", first.hash), false);
});

test("requires a meaningful removal request message", () => {
  assert.match(normalizeRemovalMessage("too short").error, /at least 10 characters/);
  assert.equal(normalizeRemovalMessage("This level contains stolen content.").value, "This level contains stolen content.");
});

test("adds the owner-token column when initializing an existing library", async () => {
  const statements = [];
  const sql = async strings => {
    statements.push(strings.join(" "));
    return [];
  };
  await ensureCommunitySchema(sql);
  assert.ok(statements.some(statement => /ALTER TABLE community_levels/.test(statement)));
  assert.ok(statements.some(statement => /owner_token_hash TEXT/.test(statement)));
});

test("rejects malformed removal requests before contacting services", async () => {
  const response = await submitRemovalRequest(new Request("https://example.test/api/community/removal-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      levelId: "43ba0e89-9942-4c54-a423-a0201d720724",
      ownerToken: "invalid-token",
      message: "Too short",
    }),
  }));
  assert.equal(response.status, 400);
});

test("returns a retry delay when the database rate limit is exhausted", async () => {
  const previousUrl = process.env.WEB_DASHERS_DATABASE_URL;
  process.env.WEB_DASHERS_DATABASE_URL = "test-database-connection-string";
  try {
    const result = await checkRateLimit(
      async () => [],
      new Request("https://example.test", { headers: { "x-real-ip": "203.0.113.5" } }),
      "upload"
    );
    assert.equal(result.allowed, false);
    assert.ok(result.retryAfter > 0);
  } finally {
    if (previousUrl === undefined) delete process.env.WEB_DASHERS_DATABASE_URL;
    else process.env.WEB_DASHERS_DATABASE_URL = previousUrl;
  }
});

test("prefers the WEB_DASHERS-prefixed database environment variable", () => {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousPrefixedUrl = process.env.WEB_DASHERS_DATABASE_URL;
  process.env.DATABASE_URL = "legacy-database-url";
  process.env.WEB_DASHERS_DATABASE_URL = "prefixed-database-url";
  try {
    assert.equal(getDatabaseConnectionString(), "prefixed-database-url");
  } finally {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousPrefixedUrl === undefined) delete process.env.WEB_DASHERS_DATABASE_URL;
    else process.env.WEB_DASHERS_DATABASE_URL = previousPrefixedUrl;
  }
});

test("builds bodyless CORS preflight responses", async () => {
  const response = jsonResponse(null, 204);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});
