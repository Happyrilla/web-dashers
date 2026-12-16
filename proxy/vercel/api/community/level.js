import {
  checkRateLimit,
  ensureCommunitySchema,
  getDatabase,
  isCommunityId,
  jsonResponse,
} from "../../lib/community.js";

export function OPTIONS() {
  return jsonResponse(null, 204);
}

export async function GET(request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!isCommunityId(id)) return jsonResponse({ error: "Invalid level ID." }, 400);

  try {
    const sql = getDatabase();
    await ensureCommunitySchema(sql);
    const rateLimit = await checkRateLimit(sql, request, "download");
    if (!rateLimit.allowed) {
      return jsonResponse(
        { error: "Download limit reached. Try again shortly." },
        429,
        { "Retry-After": String(rateLimit.retryAfter) }
      );
    }
    const rows = await sql`
      SELECT id, level_name, description, creator_name, level_data,
             song_id, song_name, level_length
      FROM community_levels
      WHERE id = ${id}
      LIMIT 1
    `;
    const level = rows[0];
    if (!level) return jsonResponse({ error: "Level not found." }, 404);

    return jsonResponse({
      id: level.id,
      name: level.level_name,
      description: level.description,
      author: level.creator_name,
      levelString: level.level_data,
      officialSong: level.song_id < 0 ? Math.abs(level.song_id) - 1 : 0,
      customSongID: level.song_id > 0 ? String(level.song_id) : "",
      songName: level.song_name,
      length: level.level_length,
    });
  } catch (error) {
    console.error("Community level download failed", error);
    return jsonResponse({ error: "The community library is temporarily unavailable." }, 503);
  }
}

export function POST() {
  return jsonResponse({ error: "Method not allowed." }, 405);
}
