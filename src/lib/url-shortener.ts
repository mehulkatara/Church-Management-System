import { supabase, supabaseConfig } from './supabase';
import {
  URLVANISH_API_BASE_URL,
  parseUrlVanishResponse,
  validateMemberPortalTargetUrl,
  validateSafeShortenedUrl,
} from './domain-logic';
import type { ChurchUrlShortenerStatus } from '../types/database';

const PREVIEW_SHORTENER_KEY_PREFIX = 'cms_preview_url_shortener_';
const DIRECT_FREE_TIER_TIMEOUT_MS = 5000;

const DEFAULT_STATUS: ChurchUrlShortenerStatus = {
  configured: false,
  enabled: true,
  provider: 'urlvanish',
  has_api_key: false,
  updated_at: null,
};

export interface ShortenMemberUrlResult {
  shortUrl: string;
  shortened: boolean;
  usedApiKey: boolean;
  fallbackUsed: boolean;
  warning: string | null;
}

function isPreviewContext(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    !supabaseConfig.isConfigured ||
    Boolean(window.sessionStorage.getItem('cms_preview_persona'))
  );
}

function loadPreviewShortenerStatus(churchId: string): ChurchUrlShortenerStatus {
  if (typeof window === 'undefined' || !churchId) return DEFAULT_STATUS;
  try {
    const raw = window.localStorage.getItem(`${PREVIEW_SHORTENER_KEY_PREFIX}${churchId}`);
    if (!raw) return DEFAULT_STATUS;
    const parsed = JSON.parse(raw) as Partial<ChurchUrlShortenerStatus>;
    return {
      configured: Boolean(parsed.configured),
      enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
      provider: 'urlvanish',
      has_api_key: Boolean(parsed.has_api_key),
      updated_at: parsed.updated_at ?? null,
    };
  } catch {
    return DEFAULT_STATUS;
  }
}

function savePreviewShortenerStatus(
  churchId: string,
  status: ChurchUrlShortenerStatus
): void {
  if (typeof window === 'undefined' || !churchId) return;
  try {
    window.localStorage.setItem(
      `${PREVIEW_SHORTENER_KEY_PREFIX}${churchId}`,
      JSON.stringify(status)
    );
  } catch {
    // ignore storage quota errors
  }
}

async function tryDirectFreeTierShorten(targetUrl: string): Promise<{
  ok: boolean;
  shortUrl?: string;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DIRECT_FREE_TIER_TIMEOUT_MS);

  try {
    const endpoint = `${URLVANISH_API_BASE_URL}?format=json&url=${encodeURIComponent(targetUrl)}`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      const parsedErr = parseUrlVanishResponse(text);
      return {
        ok: false,
        error: parsedErr.error || `UrlVanish HTTP ${response.status}`,
      };
    }
    return parseUrlVanishResponse(text);
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: 'UrlVanish request timed out' };
    }
    return { ok: false, error: 'UrlVanish service unreachable from browser' };
  } finally {
    clearTimeout(timer);
  }
}

export async function getChurchUrlShortenerStatus(
  churchId: string
): Promise<ChurchUrlShortenerStatus> {
  if (!churchId) return DEFAULT_STATUS;

  if (isPreviewContext() || !supabase) {
    return loadPreviewShortenerStatus(churchId);
  }

  const { data, error } = await supabase.rpc('get_church_url_shortener_status', {
    p_church_id: churchId,
  });

  if (error || !data) {
    return DEFAULT_STATUS;
  }

  const res = data as Partial<ChurchUrlShortenerStatus>;
  return {
    configured: Boolean(res.configured),
    enabled: res.enabled !== undefined ? Boolean(res.enabled) : true,
    provider: 'urlvanish',
    has_api_key: Boolean(res.has_api_key),
    updated_at: res.updated_at ?? null,
  };
}

export async function upsertChurchUrlShortener(params: {
  churchId: string;
  enabled: boolean;
  apiKey?: string;
  clearApiKey?: boolean;
}): Promise<ChurchUrlShortenerStatus> {
  const { churchId, enabled, apiKey = '', clearApiKey = false } = params;

  if (isPreviewContext() || !supabase) {
    const existing = loadPreviewShortenerStatus(churchId);
    const hasKey = clearApiKey
      ? false
      : Boolean(apiKey.trim()) || existing.has_api_key;
    const nextStatus: ChurchUrlShortenerStatus = {
      configured: true,
      enabled,
      provider: 'urlvanish',
      has_api_key: hasKey,
      updated_at: new Date().toISOString(),
    };
    savePreviewShortenerStatus(churchId, nextStatus);
    return nextStatus;
  }

  const { data, error } = await supabase.rpc('upsert_church_url_shortener', {
    p_church_id: churchId,
    p_enabled: enabled,
    p_api_key: apiKey.trim(),
    p_clear_api_key: clearApiKey,
  });

  if (error) {
    throw new Error(error.message);
  }

  const res = data as Partial<ChurchUrlShortenerStatus>;
  return {
    configured: Boolean(res.configured),
    enabled: res.enabled !== undefined ? Boolean(res.enabled) : true,
    provider: 'urlvanish',
    has_api_key: Boolean(res.has_api_key),
    updated_at: res.updated_at ?? null,
  };
}

/**
 * Shortens a single-use member portal URL via the server-side `shorten-member-url` proxy
 * (using the church's saved UrlVanish API key if configured & enabled, otherwise free tier).
 * Automatically falls back to the full portal URL with a non-blocking warning if UrlVanish fails.
 */
export async function shortenMemberPortalUrl(params: {
  churchId: string;
  targetUrl: string;
}): Promise<ShortenMemberUrlResult> {
  const validation = validateMemberPortalTargetUrl(params.targetUrl);
  const safeFallbackUrl = validation.valid ? validation.normalized : params.targetUrl;

  if (!validation.valid) {
    return {
      shortUrl: safeFallbackUrl,
      shortened: false,
      usedApiKey: false,
      fallbackUsed: true,
      warning: validation.error || 'Could not validate link for shortening — sharing full link instead.',
    };
  }

  if (isPreviewContext() || !supabase) {
    const direct = await tryDirectFreeTierShorten(safeFallbackUrl);
    if (direct.ok && direct.shortUrl) {
      return {
        shortUrl: direct.shortUrl,
        shortened: true,
        usedApiKey: false,
        fallbackUsed: false,
        warning: null,
      };
    }
    return {
      shortUrl: safeFallbackUrl,
      shortened: false,
      usedApiKey: false,
      fallbackUsed: true,
      warning: `Could not shorten link via UrlVanish (${direct.error || 'service unavailable'}). Sharing full portal link instead.`,
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke('shorten-member-url', {
      body: {
        churchId: params.churchId,
        targetUrl: safeFallbackUrl,
      },
    });

    if (error) {
      const msg = error instanceof Error ? error.message : String(error);
      // If the Edge Function is not deployed yet, attempt unauthenticated free-tier direct call once
      if (msg.includes('Failed to send a request to the Edge Function')) {
        const direct = await tryDirectFreeTierShorten(safeFallbackUrl);
        if (direct.ok && direct.shortUrl) {
          return {
            shortUrl: direct.shortUrl,
            shortened: true,
            usedApiKey: false,
            fallbackUsed: false,
            warning: null,
          };
        }
      }

      return {
        shortUrl: safeFallbackUrl,
        shortened: false,
        usedApiKey: false,
        fallbackUsed: true,
        warning: 'Could not shorten link via UrlVanish right now. Sharing the full portal link instead.',
      };
    }

    const res = data as {
      ok?: boolean;
      shortUrl?: string;
      shortened?: boolean;
      usedApiKey?: boolean;
      fallbackUsed?: boolean;
      warning?: string | null;
    } | null;

    const validatedShort = validateSafeShortenedUrl(res?.shortUrl);
    if (res?.ok && validatedShort) {
      return {
        shortUrl: validatedShort,
        shortened: true,
        usedApiKey: Boolean(res.usedApiKey),
        fallbackUsed: false,
        warning: null,
      };
    }

    return {
      shortUrl: safeFallbackUrl,
      shortened: false,
      usedApiKey: Boolean(res?.usedApiKey),
      fallbackUsed: true,
      warning:
        res?.warning ||
        'Could not shorten link via UrlVanish right now. Sharing the full portal link instead.',
    };
  } catch {
    return {
      shortUrl: safeFallbackUrl,
      shortened: false,
      usedApiKey: false,
      fallbackUsed: true,
      warning: 'Could not reach UrlVanish shortener. Sharing the full portal link instead.',
    };
  }
}
