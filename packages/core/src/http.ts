export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function text(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export function redirect(location: string, status = 302): Response {
  return new Response(null, { status, headers: { location } });
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: Georgia, "Times New Roman", serif; margin: 0; background: #f6f1e8; color: #1d1a16; }
    main { max-width: 42rem; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
    h1 { font-size: 1.8rem; margin-bottom: 0.5rem; }
    p, li { line-height: 1.5; }
    a.button, button { display: inline-block; background: #1f4d3a; color: #fff; text-decoration: none; border: 0; padding: 0.7rem 1rem; border-radius: 0.4rem; font: inherit; }
    a.secondary { color: #1f4d3a; }
    .card { background: #fff; border: 1px solid #e2d8c8; border-radius: 0.6rem; padding: 1rem 1.1rem; margin: 1rem 0; }
    .muted { color: #5c564c; }
  </style>
</head>
<body>
  <main>
    ${body}
  </main>
</body>
</html>`;
}

export async function readJson<T>(request: Request): Promise<T> {
  return (await request.json()) as T;
}

export function methodNotAllowed(): Response {
  return json({ error: "Method not allowed." }, 405);
}

export function notFound(): Response {
  return json({ error: "Not found." }, 404);
}

export function unauthorized(): Response {
  return json({ error: "Unauthorized." }, 401);
}

export function bearerAuthorized(request: Request, secret: string | undefined): boolean {
  if (!secret) {
    return true;
  }
  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (header.length !== expected.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < header.length; i += 1) {
    diff |= header.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}
