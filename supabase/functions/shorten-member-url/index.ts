// Supabase Edge Function: Shorten Member Portal URL via UrlVanish
// Verifies church staff caller, applies the church's stored UrlVanish API key if saved & active
// (otherwise uses UrlVanish free tier), validates the returned URL, and falls back gracefully.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const URLVANISH_ENDPOINT = 'https://urlvanish.com/api/shorten';
const REQUEST_TIMEOUT_MS = 8000;

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...buildCorsHeaders(req),
    },
  });
}

function validateTargetPortalUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, normalized: '', error: 'Valid target portal URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: trimmed, error: 'Invalid portal URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, normalized: trimmed, error: 'Portal URL must use HTTP or HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, normalized: trimmed, error: 'Portal URL must not embed credentials.' };
  }
  if (!parsed.pathname.includes('/member-portal')) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Only Church Member Portal links may be shortened.',
    };
  }
  const token = (parsed.searchParams.get('token') || '').trim();
  if (!token) {
    return { valid: false, normalized: trimmed, error: 'Portal link token is missing.' };
  }

  return { valid: true, normalized: parsed.toString() };
}

function validateSafeShortenedUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host.includes(':') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
  ) {
    return null;
  }

  return parsed.toString();
}

async function isAuthorizedChurchStaff(
  serviceClient: ReturnType<typeof createClient>,
  userId: string,
  churchId: string
): Promise<boolean> {
  const { data: pa } = await serviceClient
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (pa) return true;

  const { data: accessRows } = await serviceClient
    .from('church_access')
    .select('role')
    .eq('church_id', churchId)
    .eq('user_id', userId)
    .eq('status', 'approved');

  const roles = (accessRows || []).map((r: { role: string }) => r.role);
  return roles.some((role: string) => ['admin', 'accountant', 'collector'].includes(role));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(
      req,
      { error: 'Supabase environment variables are not configured on Edge Function runtime.' },
      500
    );
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(req, { error: 'Missing bearer authentication token.' }, 401);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userError,
  } = await authClient.auth.getUser();

  if (userError || !user) {
    return jsonResponse(req, { error: 'Invalid or expired user session.' }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request body.' }, 400);
  }

  const churchId = typeof body.churchId === 'string' ? body.churchId.trim() : '';
  const rawTargetUrl = typeof body.targetUrl === 'string' ? body.targetUrl : '';

  if (!churchId || !rawTargetUrl) {
    return jsonResponse(req, { error: 'churchId and targetUrl are required.' }, 400);
  }

  const targetValidation = validateTargetPortalUrl(rawTargetUrl);
  if (!targetValidation.valid) {
    return jsonResponse(req, { error: targetValidation.error || 'Invalid target URL.' }, 400);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey);
  const authorized = await isAuthorizedChurchStaff(serviceClient, user.id, churchId);
  if (!authorized) {
    return jsonResponse(req, { error: 'Insufficient permissions to shorten member portal links.' }, 403);
  }

  const cleanTargetUrl = targetValidation.normalized;
  let storedApiKey: string | null = null;
  let usedApiKey = false;

  try {
    const { data: configRow } = await serviceClient
      .from('church_url_shorteners')
      .select('enabled, api_key')
      .eq('church_id', churchId)
      .maybeSingle();

    if (configRow && configRow.enabled !== false && typeof configRow.api_key === 'string') {
      const trimmedKey = configRow.api_key.trim();
      if (trimmedKey.length > 0) {
        storedApiKey = trimmedKey;
        usedApiKey = true;
      }
    }
  } catch {
    // Non-fatal: continue with free tier if table/row lookup fails
    storedApiKey = null;
    usedApiKey = false;
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const upstreamUrl = `${URLVANISH_ENDPOINT}?format=json&url=${encodeURIComponent(cleanTargetUrl)}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (storedApiKey) {
      headers['Authorization'] = `Bearer ${storedApiKey}`;
    }

    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    const rateLimitRemaining = upstreamRes.headers.get('X-RateLimit-Remaining');
    const rawBody = await upstreamRes.text();

    let parsedJson: Record<string, unknown> | null = null;
    try {
      parsedJson = rawBody.trim().startsWith('{')
        ? (JSON.parse(rawBody) as Record<string, unknown>)
        : null;
    } catch {
      parsedJson = null;
    }

    if (!upstreamRes.ok) {
      const upstreamErr =
        (parsedJson && typeof parsedJson.error === 'string' && parsedJson.error) ||
        (parsedJson && typeof parsedJson.message === 'string' && parsedJson.message) ||
        `UrlVanish returned HTTP ${upstreamRes.status}`;

      return jsonResponse(req, {
        ok: false,
        shortUrl: cleanTargetUrl,
        shortened: false,
        usedApiKey,
        fallbackUsed: true,
        rateLimitRemaining,
        warning: `Could not shorten link via UrlVanish (${upstreamErr}). Sharing full portal link instead.`,
      });
    }

    const candidateUrl =
      (parsedJson && typeof parsedJson.shorturl === 'string' && parsedJson.shorturl) ||
      (parsedJson && typeof parsedJson.shortUrl === 'string' && parsedJson.shortUrl) ||
      (parsedJson && typeof parsedJson.url === 'string' && parsedJson.url) ||
      (parsedJson ? '' : rawBody);

    const safeShortUrl = validateSafeShortenedUrl(candidateUrl);
    if (!safeShortUrl) {
      const apiErr =
        (parsedJson && typeof parsedJson.error === 'string' && parsedJson.error) ||
        'UrlVanish did not return a valid shortened URL';
      return jsonResponse(req, {
        ok: false,
        shortUrl: cleanTargetUrl,
        shortened: false,
        usedApiKey,
        fallbackUsed: true,
        rateLimitRemaining,
        warning: `Could not shorten link via UrlVanish (${apiErr}). Sharing full portal link instead.`,
      });
    }

    return jsonResponse(req, {
      ok: true,
      shortUrl: safeShortUrl,
      shortened: true,
      usedApiKey,
      fallbackUsed: false,
      rateLimitRemaining,
      warning: null,
    });
  } catch (err: unknown) {
    const reason =
      err instanceof Error && err.name === 'AbortError'
        ? 'request timed out'
        : 'service unreachable';
    return jsonResponse(req, {
      ok: false,
      shortUrl: cleanTargetUrl,
      shortened: false,
      usedApiKey,
      fallbackUsed: true,
      warning: `Could not reach UrlVanish (${reason}). Sharing full portal link instead.`,
    });
  } finally {
    clearTimeout(timeoutHandle);
  }
});
