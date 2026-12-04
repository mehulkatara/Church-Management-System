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
      const previewSelfId =
        activeRole === 'member' ||
        activeRole === 'accountant' ||
        activeRole === 'analytics' ||
        activeRole === 'collector'
          ? 'u-member-002'
          : null;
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
  const myStanding = currentMemberId
    ? rankings.find((entry) => entry.memberId === currentMemberId) || null
    : null;
  const isPeerMasked = serverNamesMasked || leaderboardPreferences.mask_member_names;

  return (
    <section
      aria-labelledby="member-dashboard-leaderboard-heading"
      className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl"
    >
      {/* Header + Personal Standing Strip (Matches Member Portal View) */}
      <div className="p-6 border-b border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2
              id="member-dashboard-leaderboard-heading"
              className="text-lg font-bold text-white tracking-tight flex items-center gap-2"
            >
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Church Leaderboard</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {fyLabel} standings &middot; Active members only
              {isPeerMasked && ' · Peer names partially masked'}
            </p>
          </div>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
            {isLoading
              ? '—'
              : `${rankings.length} Active Donor${rankings.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {/* Privacy Notice when peer names are masked */}
        {isPeerMasked && (
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3.5 py-2 text-[11px] text-slate-400 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>
              Other congregation member names are partially masked (e.g.{' '}
              <span className="font-mono text-slate-200">R*** K***</span>) for privacy.
            </span>
          </div>
        )}

        {/* Personal Standing Strip */}
        <div className="bg-slate-950 border border-slate-800 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          {isLoading ? (
            <div className="text-slate-400">Calculating your standing in {fyLabel}...</div>
          ) : loadError ? (
            <div role="alert" className="text-rose-400">
              {loadError}
            </div>
          ) : myStanding ? (
            <>
              <div className="space-y-0.5">
                <div className="text-slate-400">Your Standing in {fyLabel}</div>
                <div className="text-sm font-semibold text-white">
                  {myStanding.memberName}
                  {myStanding.memberNumber && (
                    <>
                      <span className="mx-1.5 text-slate-600">&middot;</span>
                      <span className="font-mono text-sky-400">
                        {myStanding.memberNumber}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-6">
                <div>
                  <div className="text-slate-400">Rank</div>
                  <div className="text-base font-bold font-mono tabular-nums text-amber-400">
                    #{myStanding.rank}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-slate-400">FY Total</div>
                  <div className="text-base font-bold font-mono tabular-nums text-white">
                    {formatINR(myStanding.totalAmount)}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="text-slate-400">
              No ranked donations recorded under your membership for {fyLabel}.
            </div>
          )}
        </div>
      </div>

      {/* Top 10 Leaderboard Table (Matches Member Portal View) */}
      <div className="overflow-x-auto">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-400">
            Calculating rankings...
          </div>
        ) : loadError ? (
          <div role="alert" className="p-10 text-center text-sm text-rose-400">
            {loadError}
          </div>
        ) : top10.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No leaderboard contributions recorded for {fyLabel}.
          </div>
        ) : (
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-medium">
                <th className="py-3 px-4 w-20">Rank</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Member #</th>
                <th className="py-3 px-4 text-right">FY Giving Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {top10.map((entry, idx) => {
                const isSelf = Boolean(currentMemberId && currentMemberId === entry.memberId);
                return (
                  <tr
                    key={`${entry.memberId}-${entry.rank}-${idx}`}
                    className={
                      isSelf
                        ? 'bg-sky-500/10 text-white'
                        : 'hover:bg-slate-800/30 transition-colors'
                    }
                  >
                    <td className="py-3.5 px-4 font-mono tabular-nums font-bold text-amber-400">
                      #{entry.rank}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-medium text-white">{entry.memberName}</span>
                      {isSelf && (
                        <span className="text-sky-400 font-medium">
                          <span className="mx-1.5 text-slate-600">&middot;</span>You
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-400">
                      {entry.memberNumber || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-white">
                      {formatINR(entry.totalAmount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
