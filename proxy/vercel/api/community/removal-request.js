import {
  checkRateLimit,
  ensureCommunitySchema,
  getDatabase,
  isCommunityId,
  jsonResponse,
  normalizeRemovalMessage,
  ownerTokenMatches,
} from "../../lib/community.js";

const FORMSPREE_ENDPOINT = "https://formspree.io/f/xgobebez";
const MAX_REQUEST_BYTES = 8_000;

export function OPTIONS() {
  return jsonResponse(null, 204);
}

export async function POST(request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: "Request is too large." }, 413);
  }

  let payload;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_REQUEST_BYTES) {
      return jsonResponse({ error: "Request is too large." }, 413);
    }
    payload = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Invalid JSON request." }, 400);
  }

  const levelId = payload && typeof payload.levelId === "string" ? payload.levelId : "";
  const ownerToken = payload && typeof payload.ownerToken === "string" ? payload.ownerToken : "";
  const message = normalizeRemovalMessage(payload && payload.message);
  if (!isCommunityId(levelId)) return jsonResponse({ error: "Invalid level ID." }, 400);
  if (message.error) return jsonResponse({ error: message.error }, 400);

  try {
    const sql = getDatabase();
    await ensureCommunitySchema(sql);
    const rateLimit = await checkRateLimit(sql, request, "removal");
    if (!rateLimit.allowed) {
      return jsonResponse(
        { error: "Removal request limit reached. Try again later." },
        429,
        { "Retry-After": String(rateLimit.retryAfter) }
      );
    }

    const rows = await sql`
      SELECT level_name, creator_name, owner_token_hash
      FROM community_levels
      WHERE id = ${levelId}
      LIMIT 1
    `;
    const level = rows[0];
    if (!level) return jsonResponse({ error: "Level not found." }, 404);
    if (!ownerTokenMatches(ownerToken, level.owner_token_hash)) {
      return jsonResponse(
        { error: "Only the browser that published this level can request its removal." },
        403
      );
    }

    const formResponse = await fetch(FORMSPREE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        _subject: `Community level removal request: ${level.level_name}`,
        level_id: levelId,
        level_name: level.level_name,
        creator_name: level.creator_name,
        message: message.value,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!formResponse.ok) {
      console.error("Formspree rejected a community level removal request", {
        status: formResponse.status,
      });
      return jsonResponse({ error: "Formspree could not accept the request. Please try again later." }, 502);
    }

    return jsonResponse({ sent: true });
  } catch (error) {
    console.error("Community level removal request failed", error);
    return jsonResponse({ error: "Could not send the removal request. Please try again later." }, 503);
  }
}

export function GET() {
  return jsonResponse({ error: "Method not allowed." }, 405);
}
