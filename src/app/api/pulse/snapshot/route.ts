import { timingSafeEqual } from "node:crypto";
import { getPulseProductSnapshot } from "@/server/pulse/snapshot";

export const dynamic = "force-dynamic";

const MIN_SECRET_LENGTH = 32;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function isAuthorized(request: Request): boolean {
  const secret = process.env.PULSE_REPORT_SECRET?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) return false;

  const token = match[1].trim();
  const expectedBuf = Buffer.from(secret, "utf8");
  const providedBuf = Buffer.from(token, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;

  return timingSafeEqual(expectedBuf, providedBuf);
}

export async function GET(request: Request): Promise<Response> {
  if (!isAuthorized(request)) {
    return Response.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const snapshot = await getPulseProductSnapshot();
    return Response.json(snapshot, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return Response.json(
      { error: "database_unavailable" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
