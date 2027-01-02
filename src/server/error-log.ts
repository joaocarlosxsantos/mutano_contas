export function sanitizeServerErrorForLog(err: unknown) {
  const name = err instanceof Error ? err.name : typeof err;
  const rawCode =
    (err as { code?: unknown })?.code ??
    ((err as { cause?: { code?: unknown } })?.cause)?.code;
  const pgCode =
    typeof rawCode === "string" && /^[A-Za-z0-9_]{1,32}$/.test(rawCode)
      ? rawCode
      : undefined;

  const cleanMsg = (raw: string): string => {
    if (
      /failed query:|params:|select\s|insert\s|update\s|delete\s|postgres:|postgresql:|bearer\s|token|secret|password/i.test(
        raw,
      )
    ) {
      return "[redacted_sql_or_secret]";
    }
    return raw
      .replace(/https?:\/\/\S+/g, "[url]")
      .replace(/\S+@\S+/g, "[email]")
      .replace(
        /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{3,5}[\s.-]\d{2,4}(?:[\s.-]\d{2,4})*/g,
        "[num]",
      )
      .replace(/\d{4,}/g, "[num]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160);
  };

  const message =
    err instanceof Error ? cleanMsg(err.message) : cleanMsg(String(err));
  const causeMessage =
    err instanceof Error && err.cause instanceof Error
      ? cleanMsg(err.cause.message)
      : undefined;
  const stackFrames =
    err instanceof Error && typeof err.stack === "string"
      ? err.stack
          .split("\n")
          .slice(1)
          .filter((line) => /^\s*at\s+/.test(line))
          .slice(0, 4)
          .map((line) => line.trim())
          .join(" | ")
          .slice(0, 320)
      : undefined;

  return { name, pgCode, message, causeMessage, stackFrames };
}
