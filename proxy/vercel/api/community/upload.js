import {
  checkRateLimit,
  createOwnerToken,
  ensureCommunitySchema,
  getDatabase,
  jsonResponse,
  normalizeUpload,
} from "../../lib/community.js";

export function OPTIONS() {
  return jsonResponse(null, 204);
}

export async function POST(request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 1_500_000) {
    return jsonResponse({ error: "Upload is too large." }, 413);
  }

  let payload;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > 1_500_000) {
      return jsonResponse({ error: "Upload is too large." }, 413);
    }
    payload = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Invalid JSON request." }, 400);
  }

  const normalized = normalizeUpload(payload);
  if (normalized.error) return jsonResponse({ error: normalized.error }, 400);

  try {
    const sql = getDatabase();
    await ensureCommunitySchema(sql);
    const rateLimit = await checkRateLimit(sql, request, "upload");
    if (!rateLimit.allowed) {
      return jsonResponse(
        { error: "Upload limit reached. Try again later." },
        429,
        { "Retry-After": String(rateLimit.retryAfter) }
      );
    }

    const level = normalized.value;
    const ownerToken = createOwnerToken();
    const rows = await sql`
      INSERT INTO community_levels (
        id, level_name, description, creator_name, level_data,
        song_id, song_name, level_length, content_hash, owner_token_hash
      ) VALUES (
        ${level.id}, ${level.levelName}, ${level.description}, ${level.creatorName},
        ${level.levelData}, ${level.songId}, ${level.songName}, ${level.levelLength},
        ${level.contentHash}, ${ownerToken.hash}
      )
      ON CONFLICT (content_hash) DO NOTHING
      RETURNING id
    `;

    if (!rows.length) {
      return jsonResponse({ error: "That level is already in the community library." }, 409);
    }
    return jsonResponse({ id: rows[0].id, ownerToken: ownerToken.token }, 201);
  } catch (error) {
    console.error("Community level upload failed", error);
    return jsonResponse({ error: "The community library is temporarily unavailable." }, 503);
  }
}

export function GET() {
  return jsonResponse({ error: "Method not allowed." }, 405);
}
