import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase, supabaseConfig } from '../../lib/supabase';
import { fetchChurchLeaderboardData } from '../../lib/leaderboard-settings';
import {
  calculateRankings,
  formatINR,
  getFinancialYear,
  buildDynamicFinancialYearOptions,
  resolveActiveFinancialYearSelection,
  maskLeaderboardDonorName,
  DonorRankingInput,
  DonorRankedOutput,
} from '../../lib/domain-logic';
import { Trophy, Sparkles, EyeOff, Lock } from 'lucide-react';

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

export const LeaderboardScreen: React.FC = () => {
  const {
    activeChurch,
    activeRole,
    isPlatformAdmin,
    user,
    leaderboardPreferences,
  } = useAuth();

  const [discoveredFyInputs, setDiscoveredFyInputs] = useState<string[]>([]);
  const fyOptions = useMemo(
    () => buildDynamicFinancialYearOptions(discoveredFyInputs),
    [discoveredFyInputs]
  );
  const [selectedFy, setSelectedFy] = useState(() => getFinancialYear(new Date()).fyCode);
  const hasUserSelectedFyRef = useRef(false);
  const [rankings, setRankings] = useState<DonorRankedOutput[]>([]);
  const [currentMemberId, setCurrentMemberId] = useState<string | null>(null);
  const [serverIsHidden, setServerIsHidden] = useState(false);
  const [serverNamesMasked, setServerNamesMasked] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const isStaff =
    isPlatformAdmin ||
    activeRole === 'accountant' ||
    activeRole === 'analytics' ||
    activeRole === 'collector';

  const currentFyInfo = fyOptions.find((f) => f.fyCode === selectedFy) || fyOptions[0];

  useEffect(() => {
    hasUserSelectedFyRef.current = false;
    setSelectedFy(getFinancialYear(new Date()).fyCode);
    setDiscoveredFyInputs([]);
    setServerIsHidden(false);
    setServerNamesMasked(false);
    setLoadError(null);
  }, [activeChurch?.id]);

  useEffect(() => {
    if (!activeChurch) {
      setRankings([]);
      setIsLoading(false);
      return;
    }

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    const isPreviewMode = !supabaseConfig.isConfigured || !supabase || Boolean(storedPersona);

    if (isPreviewMode) {
      setIsLoading(false);
      setLoadError(null);
      const hiddenForMember = !isStaff && !leaderboardPreferences.show_to_members;
      setServerIsHidden(hiddenForMember);
      const applyPreviewMask = !isStaff && leaderboardPreferences.mask_member_names;
      setServerNamesMasked(applyPreviewMask);

      const previewSelfId =
        activeRole === 'member' ||
        activeRole === 'accountant' ||
        activeRole === 'analytics' ||
        activeRole === 'collector'
          ? 'u-member-002'
          : null;
      setCurrentMemberId(previewSelfId);

      if (hiddenForMember) {
        setRankings([]);
        return;
      }

      const computed = calculateRankings(PREVIEW_SAMPLE_DONORS).map((entry) => ({
        ...entry,
        memberName:
          applyPreviewMask && entry.memberId !== previewSelfId
            ? maskLeaderboardDonorName(entry.memberName)
            : entry.memberName,
      }));
      setRankings(computed);
      return;
    }

    let cancelled = false;

    const loadLeaderboard = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await fetchChurchLeaderboardData({
          churchId: activeChurch.id,
          startDate: currentFyInfo.startDate,
          endDate: currentFyInfo.endDate,
        });
        if (cancelled) return;

        setServerIsHidden(result.isHidden);
        setServerNamesMasked(result.namesMasked);
        setCurrentMemberId(result.currentMemberId);
        setRankings(result.rankings);

        if (result.availableFys.length > 0) {
          setDiscoveredFyInputs(result.availableFys);
          const nextOptions = buildDynamicFinancialYearOptions(result.availableFys);
          setSelectedFy((prev) =>
            resolveActiveFinancialYearSelection({
              currentSelection: prev,
              hasUserSelected: hasUserSelectedFyRef.current,
              fyOptions: nextOptions,
              discoveredFyInputs: result.availableFys,
            })
          );
        }
      } catch (err: unknown) {
        if (cancelled) return;
        console.error('Error loading leaderboard:', err);
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load church leaderboard.'
        );
        setRankings([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadLeaderboard();
    return () => {
      cancelled = true;
    };
  }, [
    activeChurch,
    activeRole,
    isStaff,
    user?.id,
    currentFyInfo.startDate,
    currentFyInfo.endDate,
    leaderboardPreferences.mask_member_names,
    leaderboardPreferences.show_to_members,
  ]);

  const isMemberViewHidden =
    !isStaff && (serverIsHidden || !leaderboardPreferences.show_to_members);

  if (isMemberViewHidden) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-slate-400">
            <EyeOff className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            Leaderboard Currently Hidden
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            <strong className="text-slate-200">{activeChurch?.name}</strong> has turned off the
            member leaderboard in Church Settings. Your personal donation statements and receipts
            remain available under <strong className="text-slate-200">My Statements</strong>.
          </p>
        </div>
      </div>
    );
  }

  const top10 = rankings.slice(0, 10);
  const currentMemberRankObj = currentMemberId
    ? rankings.find((r) => r.memberId === currentMemberId)
    : null;

  const getRankBadge = (rank: number) => {
    if (rank === 1) {
      return (
        <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 font-bold text-xs tabular-nums flex items-center justify-center border border-amber-500/40">
          1
        </span>
      );
    }
    if (rank === 2) {
      return (
        <span className="w-6 h-6 rounded-full bg-slate-300/20 text-slate-200 font-bold text-xs tabular-nums flex items-center justify-center border border-slate-300/40">
          2
        </span>
      );
    }
    if (rank === 3) {
      return (
        <span className="w-6 h-6 rounded-full bg-amber-700/20 text-amber-500 font-bold text-xs tabular-nums flex items-center justify-center border border-amber-700/40">
          3
        </span>
      );
    }
    return (
      <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-400 font-mono tabular-nums text-xs flex items-center justify-center">
        {rank}
      </span>
    );
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-400" />
            <span>Church Giving Leaderboard</span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Church: <strong className="text-slate-200">{activeChurch?.name}</strong> &bull;{' '}
            <span className="font-mono">{currentFyInfo.label}</span>
            {isStaff && (leaderboardPreferences.mask_member_names || !leaderboardPreferences.show_to_members) && (
              <>
                {' '}
                &bull;{' '}
                <span className="text-sky-300">
                  Staff view (
                  {!leaderboardPreferences.show_to_members
                    ? 'hidden from members'
                    : 'member view names masked'}
                  )
                </span>
              </>
            )}
          </p>
        </div>

        {/* Financial Year Selector */}
        <select
          aria-label="Financial Year"
          value={currentFyInfo.fyCode}
          onChange={(e) => {
            hasUserSelectedFyRef.current = true;
            setSelectedFy(e.target.value);
          }}
          className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500 cursor-pointer"
        >
          {fyOptions.map((f) => (
            <option key={f.fyCode} value={f.fyCode}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      {/* Member Privacy Notice when peer names are masked */}
      {!isStaff && (serverNamesMasked || leaderboardPreferences.mask_member_names) && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-[11px] text-slate-400 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>
            Other congregation member names are partially masked (e.g.{' '}
            <span className="font-mono text-slate-200">R*** K***</span>) for privacy.
          </span>
        </div>
      )}

      {/* Current User's Personal Rank Card */}
      <div className="bg-gradient-to-r from-sky-950/40 via-slate-900 to-slate-900 border border-sky-500/30 rounded-2xl p-5 shadow-xl flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] text-slate-400 font-mono tracking-wider block">
              Your Personal Standing
            </span>
            <h2 className="text-base font-bold text-white">
              {currentMemberRankObj ? (
                <span>
                  Rank <strong className="text-sky-400 tabular-nums">#{currentMemberRankObj.rank}</strong> in{' '}
                  {currentFyInfo.label}
                </span>
              ) : (
                <span className="text-slate-400">Not ranked (No qualifying donations this FY)</span>
              )}
            </h2>
            {currentMemberRankObj && (
              <span className="text-xs text-emerald-400 font-mono tabular-nums">
                Total Giving: {formatINR(currentMemberRankObj.totalAmount)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Leaderboard Table (Top 10 Summary) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-white tracking-tight">
              Top Contributors ({currentFyInfo.label})
            </h3>
            <span className="text-[10px] text-slate-500">
              Competition ranking (1, 2, 2, 4). Active members only.
            </span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
            {rankings.length} Active Donors
          </span>
        </div>

        <div className="divide-y divide-slate-800/60 text-xs">
          {isLoading ? (
            <div className="py-8 text-center text-slate-500">Calculating rankings...</div>
          ) : loadError ? (
            <div className="py-8 text-center text-red-400">{loadError}</div>
          ) : top10.length === 0 ? (
            <div className="py-8 text-center text-slate-500">
              No active member donations recorded for {currentFyInfo.label} yet.
            </div>
          ) : (
            top10.map((donor) => {
              const isSelf = currentMemberId === donor.memberId;
              return (
                <div
                  key={donor.memberId}
                  className={`px-5 py-3.5 flex items-center justify-between hover:bg-slate-800/40 transition-colors ${
                    isSelf ? 'bg-sky-500/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {getRankBadge(donor.rank)}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{donor.memberName}</span>
                        {isSelf && (
                          <span className="text-sky-300 font-medium">
                            &middot; You
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                        Rank #{donor.rank} &middot; {donor.memberNumber}
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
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
        <div className="p-3 bg-slate-950/60 border-t border-slate-800 text-[11px] text-slate-500">
          Leaderboard ties depend on donation total only. Secondary ordering is stable.
        </div>
      </div>
    </div>
  );
};
