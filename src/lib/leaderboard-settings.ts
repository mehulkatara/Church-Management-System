import { supabase, supabaseConfig } from './supabase';
import {
  DEFAULT_LEADERBOARD_PREFERENCES,
  normalizeLeaderboardPreferences,
  type DonorRankedOutput,
} from './domain-logic';
import type { LeaderboardPreferences } from '../types/database';

const PREVIEW_LEADERBOARD_PREFS_PREFIX = 'cms_preview_leaderboard_prefs_';

export const LEADERBOARD_SETTINGS_KEY = 'leaderboard_preferences';
export const LEADERBOARD_PREFS_EVENT = 'cms:leaderboard-preferences-changed';

export interface ChurchLeaderboardRpcResult {
  isHidden: boolean;
  namesMasked: boolean;
  currentMemberId: string | null;
  availableFys: string[];
  preferences: LeaderboardPreferences;
  rankings: DonorRankedOutput[];
}

function isPreviewContext(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    !supabaseConfig.isConfigured ||
    Boolean(window.sessionStorage.getItem('cms_preview_persona'))
  );
}

export function loadPreviewLeaderboardPreferences(churchId: string): LeaderboardPreferences {
  if (typeof window === 'undefined' || !churchId) {
    return { ...DEFAULT_LEADERBOARD_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(`${PREVIEW_LEADERBOARD_PREFS_PREFIX}${churchId}`);
    if (!raw) return { ...DEFAULT_LEADERBOARD_PREFERENCES };
    return normalizeLeaderboardPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_LEADERBOARD_PREFERENCES };
  }
}

export function savePreviewLeaderboardPreferences(
  churchId: string,
  preferences: LeaderboardPreferences
): LeaderboardPreferences {
  const normalized = normalizeLeaderboardPreferences(preferences);
  if (typeof window !== 'undefined' && churchId) {
    try {
      window.localStorage.setItem(
        `${PREVIEW_LEADERBOARD_PREFS_PREFIX}${churchId}`,
        JSON.stringify(normalized)
      );
      window.dispatchEvent(
        new CustomEvent(LEADERBOARD_PREFS_EVENT, {
          detail: { churchId, preferences: normalized },
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized;
}

export async function getChurchLeaderboardPreferences(
  churchId: string
): Promise<LeaderboardPreferences> {
  if (!churchId) return { ...DEFAULT_LEADERBOARD_PREFERENCES };

  if (isPreviewContext() || !supabase) {
    return loadPreviewLeaderboardPreferences(churchId);
  }

  const { data, error } = await supabase
    .from('church_settings')
    .select('setting_value')
    .eq('church_id', churchId)
    .eq('setting_key', LEADERBOARD_SETTINGS_KEY)
    .maybeSingle();

  if (error || !data) {
    return { ...DEFAULT_LEADERBOARD_PREFERENCES };
  }

  return normalizeLeaderboardPreferences(data.setting_value);
}

export async function saveChurchLeaderboardPreferences(params: {
  churchId: string;
  preferences: LeaderboardPreferences;
}): Promise<LeaderboardPreferences> {
  const normalized = normalizeLeaderboardPreferences(params.preferences);

  if (isPreviewContext() || !supabase) {
    return savePreviewLeaderboardPreferences(params.churchId, normalized);
  }

  const { data, error } = await supabase.rpc('upsert_church_leaderboard_settings', {
    p_church_id: params.churchId,
    p_mask_member_names: normalized.mask_member_names,
    p_show_to_members: normalized.show_to_members,
    p_show_in_share_links: normalized.show_in_share_links,
  });

  if (error) {
    throw new Error(error.message || 'Failed to save leaderboard settings.');
  }

  const saved = normalizeLeaderboardPreferences(data);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(LEADERBOARD_PREFS_EVENT, {
        detail: { churchId: params.churchId, preferences: saved },
      })
    );
  }
  return saved;
}

export async function fetchChurchLeaderboardData(params: {
  churchId: string;
  startDate: string;
  endDate: string;
}): Promise<ChurchLeaderboardRpcResult> {
  if (!supabase || !params.churchId) {
    return {
      isHidden: false,
      namesMasked: false,
      currentMemberId: null,
      availableFys: [],
      preferences: loadPreviewLeaderboardPreferences(params.churchId),
      rankings: [],
    };
  }

  const { data, error } = await supabase.rpc('get_church_leaderboard', {
    p_church_id: params.churchId,
    p_start_date: params.startDate,
    p_end_date: params.endDate,
  });

  if (error) {
    throw new Error(error.message || 'Failed to load church leaderboard.');
  }

  const raw = (data || {}) as Record<string, unknown>;
  const rawRankings = Array.isArray(raw.rankings) ? raw.rankings : [];
  const rawFys = Array.isArray(raw.available_fys) ? raw.available_fys : [];

  const rankings: DonorRankedOutput[] = rawRankings.map((item) => {
    const row = (item || {}) as Record<string, unknown>;
    return {
      rank: Number(row.rank || 0),
      memberId: String(row.member_id || ''),
      memberName: String(row.display_name || ''),
      memberNumber: row.member_number ? String(row.member_number) : undefined,
      totalAmount: Number(row.total_amount || 0),
      isActive: Boolean(row.is_active ?? true),
    };
  });

  return {
    isHidden: Boolean(raw.is_hidden),
    namesMasked: Boolean(raw.names_masked),
    currentMemberId:
      typeof raw.current_member_id === 'string' && raw.current_member_id
        ? raw.current_member_id
        : null,
    availableFys: rawFys.filter((fy): fy is string => typeof fy === 'string'),
    preferences: normalizeLeaderboardPreferences(raw.preferences),
    rankings,
  };
}
