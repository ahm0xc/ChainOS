const windows = new Map<string, { count: number; resetAt: number }>();
const windowMs = 60_000;
const readLimit = 60;

export function clientIpOf(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function allowPublicTemplateRequest(ip: string) {
  const now = Date.now();
  const current = windows.get(ip);
  if (!current || current.resetAt <= now) {
    windows.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= readLimit) return false;
  current.count += 1;
  return true;
}
