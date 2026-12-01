import React, { useEffect, useState } from 'react';
import { Trophy, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase, supabaseConfig } from '../../lib/supabase';
import { fetchChurchLeaderboardData } from '../../lib/leaderboard-settings';
import {
  calculateRankings,
  formatINR,
  maskLeaderboardDonorName,
  type DonorRankedOutput,
  type DonorRankingInput,
} from '../../lib/domain-logic';

interface MemberDashboardLeaderboardProps {
  churchId: string;
  fyLabel: string;
  startDate: string;
  endDate: string;
}

const PREVIEW_SAMPLE_DONORS: DonorRankingInput[] = [
  {
    memberId: 'preview-m-1',
    memberName: 'Samuel Jayakumar',
    memberNumber: 'GBC-CHN-3',
    totalAmount: 14500,
    isActive: true,
  },
  {
    memberId: 'u-member-002',
    memberName: 'David Paul',
    memberNumber: 'GBC-CHN-2',
    totalAmount: 7500,
    isActive: true,
  },
  {
    memberId: 'preview-m-3',
    memberName: 'Grace Hannah',
    memberNumber: 'GBC-CHN-1',
    totalAmount: 5200,
    isActive: true,
  },
];

function getRankBadge(rank: number) {
  if (rank === 1) {
    return (
      <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 font-bold font-mono text-xs tabular-nums flex items-center justify-center border border-amber-500/40 shrink-0">
        1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="w-6 h-6 rounded-full bg-slate-300/20 text-slate-200 font-bold font-mono text-xs tabular-nums flex items-center justify-center border border-slate-300/40 shrink-0">
        2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="w-6 h-6 rounded-full bg-amber-700/20 text-amber-500 font-bold font-mono text-xs tabular-nums flex items-center justify-center border border-amber-700/40 shrink-0">
        3
      </span>
    );
  }
  return (
    <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-400 font-mono tabular-nums text-xs flex items-center justify-center shrink-0">
      {rank}
    </span>
  );
}

export const MemberDashboardLeaderboard: React.FC<MemberDashboardLeaderboardProps> = ({
  churchId,
  fyLabel,
  startDate,
  endDate,
}) => {
  const { activeRole, user, leaderboardPreferences } = useAuth();

  const [rankings, setRankings] = useState<DonorRankedOutput[]>([]);
  const [currentMemberId, setCurrentMemberId] = useState<string | null>(null);
  const [serverIsHidden, setServerIsHidden] = useState(false);
  const [serverNamesMasked, setServerNamesMasked] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!churchId || !leaderboardPreferences.show_to_members) {
      setRankings([]);
      setCurrentMemberId(null);
      setServerIsHidden(!leaderboardPreferences.show_to_members);
      setLoadError(null);
      setIsLoading(false);
      return;
    }

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    const isPreviewMode = !supabaseConfig.isConfigured || !supabase || Boolean(storedPersona);

    if (isPreviewMode) {
      const applyMask = leaderboardPreferences.mask_member_names;
      const previewSelfId = activeRole === 'member' ? 'u-member-002' : null;
      const computed = calculateRankings(PREVIEW_SAMPLE_DONORS).map((entry) => ({
        ...entry,
        memberName:
          applyMask && entry.memberId !== previewSelfId
            ? maskLeaderboardDonorName(entry.memberName)
            : entry.memberName,
      }));

      setServerIsHidden(false);
      setServerNamesMasked(applyMask);
      setCurrentMemberId(previewSelfId);
      setRankings(computed);
      setLoadError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    const loadLeaderboard = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await fetchChurchLeaderboardData({
          churchId,
          startDate,
          endDate,
        });
        if (cancelled) return;

        setServerIsHidden(result.isHidden);
        setServerNamesMasked(result.namesMasked);
        setCurrentMemberId(result.currentMemberId);
        setRankings(result.rankings);
      } catch (err: unknown) {
        if (cancelled) return;
        console.error('Error loading member dashboard leaderboard:', err);
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load church leaderboard.'
        );
        setRankings([]);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadLeaderboard();
    return () => {
      cancelled = true;
    };
  }, [
    churchId,
    startDate,
    endDate,
    activeRole,
    user?.id,
    leaderboardPreferences.show_to_members,
    leaderboardPreferences.mask_member_names,
  ]);

  if (!leaderboardPreferences.show_to_members || serverIsHidden) {
    return null;
  }

  const top10 = rankings.slice(0, 10);
  const isPeerMasked = serverNamesMasked || leaderboardPreferences.mask_member_names;

  return (
    <section
      aria-labelledby="member-dashboard-leaderboard-heading"
      className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="member-dashboard-leaderboard-heading"
            className="text-xs font-semibold text-white tracking-tight flex items-center gap-2"
          >
            <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Church Giving Leaderboard ({fyLabel})</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Top 10 contributors &middot; Competition ranking (1, 2, 2, 4) &middot; Active members only
          </p>
        </div>
        <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
          {isLoading ? '—' : `${rankings.length} Active Donor${rankings.length === 1 ? '' : 's'}`}
        </span>
      </div>

      {/* Privacy Notice when peer names are masked */}
      {isPeerMasked && (
        <div className="px-5 py-2 border-b border-slate-800/80 bg-slate-950/40 text-[11px] text-slate-400 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>
            Other congregation member names are partially masked (e.g.{' '}
            <span className="font-mono text-slate-200">R*** K***</span>) for privacy.
          </span>
        </div>
      )}

      {/* Top 10 List */}
      <div className="divide-y divide-slate-800/60 text-xs">
        {isLoading ? (
          <div className="py-8 text-center text-slate-500">Calculating rankings...</div>
        ) : loadError ? (
          <div role="alert" className="py-8 px-5 text-center text-rose-400">
            {loadError}
          </div>
        ) : top10.length === 0 ? (
          <div className="py-8 text-center text-slate-500">
            No active member donations recorded for {fyLabel} yet.
          </div>
        ) : (
          top10.map((donor) => {
            const isSelf = Boolean(currentMemberId && currentMemberId === donor.memberId);
            return (
              <div
                key={donor.memberId}
                className={`px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-800/40 transition-colors ${
                  isSelf ? 'bg-sky-500/10' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {getRankBadge(donor.rank)}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-white truncate">
                        {donor.memberName}
                      </span>
                      {isSelf && (
                        <span className="text-sky-300 font-medium whitespace-nowrap">
                          &middot; You
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono tabular-nums block">
                      Rank #{donor.rank}
                      {donor.memberNumber ? ` · ${donor.memberNumber}` : ''}
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="font-mono tabular-nums font-bold text-emerald-400 text-sm">
                    {formatINR(donor.totalAmount)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Note */}
      <div className="px-5 py-2.5 bg-slate-950/60 border-t border-slate-800 text-[11px] text-slate-500">
        Leaderboard ties depend on donation total only. Secondary ordering is stable.
      </div>
    </section>
  );
};
