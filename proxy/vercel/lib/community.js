import { neon } from "@neondatabase/serverless";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { gunzipSync } from "node:zlib";

const RATE_LIMITS = {
  search: { limit: 60, windowMs: 60_000 },
  download: { limit: 120, windowMs: 60_000 },
  upload: { limit: 5, windowMs: 60 * 60_000 },
  removal: { limit: 5, windowMs: 60 * 60_000 },
};
const MAX_LEVEL_DATA_LENGTH = 1_000_000;
let schemaPromise;

export function getDatabase() {
  const connectionString = getDatabaseConnectionString();
  return neon(connectionString);
}

export function getDatabaseConnectionString() {
  const connectionString = process.env.WEB_DASHERS_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("WEB_DASHERS_DATABASE_URL is not configured");
  }
  return connectionString;
}

export async function ensureCommunitySchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS community_levels (
          id TEXT PRIMARY KEY,
          level_name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          creator_name TEXT NOT NULL DEFAULT 'Anonymous',
          level_data TEXT NOT NULL,
          song_id INTEGER NOT NULL DEFAULT -1,
          song_name TEXT NOT NULL DEFAULT 'Stereo Madness',
          level_length SMALLINT NOT NULL DEFAULT 0,
          content_hash TEXT NOT NULL UNIQUE,
          owner_token_hash TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        ALTER TABLE community_levels
        ADD COLUMN IF NOT EXISTS owner_token_hash TEXT
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS community_levels_created_idx
        ON community_levels (created_at DESC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS community_rate_limits (
          ip_hash TEXT NOT NULL,
          action TEXT NOT NULL,
          window_start BIGINT NOT NULL,
          request_count INTEGER NOT NULL,
          PRIMARY KEY (ip_hash, action, window_start)
        )
      `;
    })();
  }

  try {
    await schemaPromise;
  } catch (error) {
    schemaPromise = null;
    throw error;
  }
}

export function normalizeUpload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Invalid upload." };
  }

  const levelName = normalizeText(payload.name, 40);
  const description = normalizeText(payload.description, 150);
  const creatorName = normalizeText(payload.author, 24) || "Anonymous";
  const levelData = typeof payload.levelString === "string" ? payload.levelString : "";
  const songId = payload.songId === undefined || payload.songId === null
    ? -1
    : Number(payload.songId);
  const levelLength = Number(payload.length ?? 0);

  if (!levelName) return { error: "Level name is required." };
  if (!Number.isSafeInteger(songId) || songId < -22 || songId > 10_000_000) {
    return { error: "Invalid song selection." };
  }
  if (!Number.isInteger(levelLength) || levelLength < 0 || levelLength > 5) {
    return { error: "Invalid level length." };
  }
  if (
    levelData.length < 20 ||
    levelData.length > MAX_LEVEL_DATA_LENGTH ||
    !/^[A-Za-z0-9_+/-]+={0,2}$/.test(levelData)
  ) {
    return { error: "Level data is invalid or too large." };
  }
  try {
    const base64 = levelData.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = gunzipSync(Buffer.from(base64, "base64"), { maxOutputLength: 5_000_000 });
    if (!decoded.length) return { error: "Level data is empty." };
  } catch {
    return { error: "Level data is not a valid compressed level." };
  }

  return {
    value: {
      id: randomUUID(),
      levelName,
      description,
      creatorName,
      levelData,
      songId,
      songName: normalizeText(payload.songName, 80) || "Unknown",
      levelLength,
      contentHash: createHash("sha256").update(levelData).digest("hex"),
    },
  };
}

export function createOwnerToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashOwnerToken(token) };
}

export function hashOwnerToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function ownerTokenMatches(token, expectedHash) {
  if (
    typeof token !== "string"
    || !/^[A-Za-z0-9_-]{43}$/.test(token)
    || typeof expectedHash !== "string"
    || !/^[a-f0-9]{64}$/.test(expectedHash)
  ) {
    return false;
  }
  const providedHash = Buffer.from(hashOwnerToken(token), "hex");
  const storedHash = Buffer.from(expectedHash, "hex");
  return timingSafeEqual(providedHash, storedHash);
}

export function normalizeRemovalMessage(value) {
  const message = normalizeText(value, 1000);
  if (message.length < 10) return { error: "Please explain why the level should be removed (at least 10 characters)." };
  return { value: message };
}

export async function checkRateLimit(sql, request, action) {
  const policy = RATE_LIMITS[action];
  if (!policy) throw new Error(`Unknown rate-limit action: ${action}`);

  const connectionString = getDatabaseConnectionString();

  const ip = request.headers.get("x-real-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
  const ipHash = createHmac("sha256", connectionString).update(ip).digest("hex");
  const now = Date.now();
  const bucket = Math.floor(now / policy.windowMs) * policy.windowMs;
  const rows = await sql`
    INSERT INTO community_rate_limits (ip_hash, action, window_start, request_count)
    VALUES (${ipHash}, ${action}, ${bucket}, 1)
    ON CONFLICT (ip_hash, action, window_start)
    DO UPDATE SET request_count = community_rate_limits.request_count + 1
    WHERE community_rate_limits.request_count < ${policy.limit}
    RETURNING request_count
  `;

  if (!rows.length) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((bucket + policy.windowMs - now) / 1000)),
    };
  }

  if (Math.random() < 0.02) {
    const oldestWindow = now - 24 * 60 * 60_000;
    await sql`DELETE FROM community_rate_limits WHERE window_start < ${oldestWindow}`;
  }

  return { allowed: true };
}

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function normalizeText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function isCommunityId(value) {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
