function isLoopback(hostname: string) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

export function isAllowedLocalRequest(req: Request) {
  try {
    const rawHost = req.headers.get("host") || new URL(req.url).host;
    const requestUrl = new URL("http://" + rawHost);
    if (!isLoopback(requestUrl.hostname)) return false;

    const fetchSite = req.headers.get("sec-fetch-site");
    if (fetchSite === "cross-site") return false;

    const origin = req.headers.get("origin");
    if (origin) {
      const originUrl = new URL(origin);
      if (!isLoopback(originUrl.hostname) || originUrl.host !== requestUrl.host) return false;
      if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
    } else if (req.method !== "GET" && fetchSite !== "same-origin") {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}