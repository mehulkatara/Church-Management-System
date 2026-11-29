import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllPages } from '../../lib/supabase-pagination';
import type { ScreenId } from '../common/Sidebar';
import {
  getFinancialYear,
  buildFinancialYearInfo,
  mergeFinancialYearOptions,
  isDateWithinRange,
  formatIndianDisplayDate,
  formatINR,
  formatReceiptDisplay,
  calculateRankings,
  computeCurrentMonthSummary,
  computeYearOverYearDelta,
  extractSupabaseErrorMessage,
  buildMonthlyFyTrend,
  buildCategoryBreakdown,
  buildMonthlyCashFlowTrend,
  buildExpenseCategoryBreakdown,
  buildMonthlyDonationComparison,
  buildMonthlyExpenseComparison,
  buildMonthlyCashFlowComparison,
  type DashboardDonationInput,
  type DashboardExpenseInput,
} from '../../lib/domain-logic';
import { DashboardAnalytics } from '../dashboard/DashboardAnalytics';
import {
  PlusCircle,
  FileSpreadsheet,
  ArrowRight,
  Wallet,
  Calendar,
  AlertCircle,
} from 'lucide-react';

interface DashboardScreenProps {
  onNavigate: (screen: ScreenId) => void;
}

interface DashboardDonationRow extends DashboardDonationInput {
  id: string;
  receipt_number: string;
  created_at?: string;
  member?:
    | {
        full_name?: string | null;
        member_number?: string | null;
      }
    | Array<{
        full_name?: string | null;
        member_number?: string | null;
      }>
    | null;
}

interface DashboardExpenseRow extends DashboardExpenseInput {
  id: string;
  payee_name: string;
  created_at?: string;
}

function formatYoYPercent(pct: number | null): string | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  if (pct > 0) return `+${pct.toFixed(1)}%`;
  if (pct < 0) return `-${Math.abs(pct).toFixed(1)}%`;
  return '0.0%';
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({ onNavigate }) => {
  const { activeChurch, activeRole, isPlatformAdmin, user, profile, pendingRequests } = useAuth();

  const activeCurrentFy = useMemo(() => getFinancialYear(new Date()), []);
  const [discoveredFyInputs, setDiscoveredFyInputs] = useState<string[]>([]);
  const fyOptions = useMemo(
    () => mergeFinancialYearOptions(7, discoveredFyInputs),
    [discoveredFyInputs]
  );
  const [selectedFy, setSelectedFy] = useState(() => getFinancialYear(new Date()).fyCode);

  const selectedFyInfo = useMemo(
    () => fyOptions.find((f) => f.fyCode === selectedFy) || fyOptions[0] || activeCurrentFy,
    [fyOptions, selectedFy, activeCurrentFy]
  );
  const previousFyInfo = useMemo(
    () => buildFinancialYearInfo(selectedFyInfo.startYear - 1),
    [selectedFyInfo.startYear]
  );
  const isViewingActiveFy = selectedFyInfo.fyCode === activeCurrentFy.fyCode;

  const [fyDonations, setFyDonations] = useState<DashboardDonationRow[]>([]);
  const [prevFyDonations, setPrevFyDonations] = useState<DashboardDonationRow[]>([]);
  const [fyExpenses, setFyExpenses] = useState<DashboardExpenseRow[]>([]);
  const [prevFyExpenses, setPrevFyExpenses] = useState<DashboardExpenseRow[]>([]);
  const [totalCollections, setTotalCollections] = useState(0);
  const [prevTotalCollections, setPrevTotalCollections] = useState(0);
  const [totalExpenses, setTotalExpenses] = useState(0);
  const [prevTotalExpenses, setPrevTotalExpenses] = useState(0);
  const [activeDonationCount, setActiveDonationCount] = useState(0);
  const [activeExpenseCount, setActiveExpenseCount] = useState(0);
  const [activeMemberCount, setActiveMemberCount] = useState(0);
  const [inactiveMemberCount, setInactiveMemberCount] = useState(0);
  const [userRank, setUserRank] = useState<number | null>(null);
  const [userTotalGiving, setUserTotalGiving] = useState(0);
  const [prevUserTotalGiving, setPrevUserTotalGiving] = useState(0);
  const [recentDonations, setRecentDonations] = useState<DashboardDonationRow[]>([]);
  const [recentExpenses, setRecentExpenses] = useState<DashboardExpenseRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isStaff =
    activeRole === 'admin' ||
    activeRole === 'accountant' ||
    activeRole === 'collector' ||
    isPlatformAdmin;
  const isAdminOrAccountant =
    activeRole === 'admin' || activeRole === 'accountant' || isPlatformAdmin;
  const isMember = activeRole === 'member';

  // Reset selected FY to current Indian Financial Year when switching churches
  useEffect(() => {
    setSelectedFy(getFinancialYear(new Date()).fyCode);
    setDiscoveredFyInputs([]);
  }, [activeChurch?.id]);

  // Discover earliest & latest church donation/expense dates so every active FY appears in selector
  useEffect(() => {
    if (!supabase || !activeChurch) {
      setDiscoveredFyInputs([]);
      return;
    }

    const client = supabase;
    let cancelled = false;

    const discoverFyBounds = async () => {
      try {
        let memberLinkId: string | null = null;
        if (isMember && user) {
          const { data: linkData } = await client
            .from('member_account_links')
            .select('member_id')
            .eq('user_id', user.id)
            .eq('church_id', activeChurch.id)
            .maybeSingle();
          memberLinkId = linkData?.member_id || null;
        }

        const buildDonationBoundQuery = (ascending: boolean) => {
          let q = client
            .from('donations')
            .select('donation_date, financial_year')
            .eq('church_id', activeChurch.id)
            .is('deleted_at', null);
          if (isMember && memberLinkId) {
            q = q.eq('member_id', memberLinkId);
          }
          return q.order('donation_date', { ascending }).limit(1);
        };

        const [{ data: minDon }, { data: maxDon }] =
          isMember && !memberLinkId
            ? [{ data: [] }, { data: [] }]
            : await Promise.all([buildDonationBoundQuery(true), buildDonationBoundQuery(false)]);

        const discovered: string[] = [];
        for (const row of [...(minDon || []), ...(maxDon || [])]) {
          if (row?.donation_date) discovered.push(row.donation_date);
          if (row?.financial_year) discovered.push(row.financial_year);
        }

        if (isAdminOrAccountant) {
          const [{ data: minExp }, { data: maxExp }] = await Promise.all([
            client
              .from('expenses')
              .select('expense_date, financial_year')
              .eq('church_id', activeChurch.id)
              .is('deleted_at', null)
              .order('expense_date', { ascending: true })
              .limit(1),
            client
              .from('expenses')
              .select('expense_date, financial_year')
              .eq('church_id', activeChurch.id)
              .is('deleted_at', null)
              .order('expense_date', { ascending: false })
              .limit(1),
          ]);

          for (const row of [...(minExp || []), ...(maxExp || [])]) {
            if (row?.expense_date) discovered.push(row.expense_date);
            if (row?.financial_year) discovered.push(row.financial_year);
          }
        }

        if (!cancelled) {
          setDiscoveredFyInputs(discovered);
        }
      } catch (err) {
        console.error('Dashboard FY discovery error:', err);
      }
    };

    void discoverFyBounds();
    return () => {
      cancelled = true;
    };
  }, [activeChurch, isAdminOrAccountant, isMember, user]);

  // Fetch paginated Selected FY + Previous FY data
  useEffect(() => {
    if (!supabase || !activeChurch) {
      setIsLoading(false);
      return;
    }

    const client = supabase;
    let cancelled = false;

    const fetchDashboardData = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        if (isStaff) {
          const membersPromise = fetchAllPages<{ membership_status: string | null }>(
            (from, to) =>
              client
                .from('members')
                .select('membership_status')
                .eq('church_id', activeChurch.id)
                .order('id', { ascending: true })
                .range(from, to)
          );

          const twoYearDonationsPromise = fetchAllPages<DashboardDonationRow>(
            (from, to) =>
              client
                .from('donations')
                .select(
                  'id, receipt_number, donation_date, amount, created_at, deleted_at, member:members(full_name, member_number), category:donation_categories(name)'
                )
                .eq('church_id', activeChurch.id)
                .is('deleted_at', null)
                .gte('donation_date', previousFyInfo.startDate)
                .lte('donation_date', selectedFyInfo.endDate)
                .order('donation_date', { ascending: false })
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to)
          );

          const twoYearExpensesPromise = isAdminOrAccountant
            ? fetchAllPages<DashboardExpenseRow>((from, to) =>
                client
                  .from('expenses')
                  .select(
                    'id, expense_date, amount, created_at, deleted_at, payee_name, category:expense_categories(name)'
                  )
                  .eq('church_id', activeChurch.id)
                  .is('deleted_at', null)
                  .gte('expense_date', previousFyInfo.startDate)
                  .lte('expense_date', selectedFyInfo.endDate)
                  .order('expense_date', { ascending: false })
                  .order('created_at', { ascending: false })
                  .order('id', { ascending: true })
                  .range(from, to)
              )
            : Promise.resolve<DashboardExpenseRow[]>([]);

          const [memData, allDonData, allExpData] = await Promise.all([
            membersPromise,
            twoYearDonationsPromise,
            twoYearExpensesPromise,
          ]);

          if (cancelled) return;

          setActiveMemberCount(memData.filter((m) => m.membership_status === 'active').length);
          setInactiveMemberCount(memData.filter((m) => m.membership_status === 'inactive').length);

          const selectedDonRows = allDonData.filter(
            (d) =>
              !d.deleted_at &&
              isDateWithinRange(d.donation_date, selectedFyInfo.startDate, selectedFyInfo.endDate)
          );
          const prevDonRows = allDonData.filter(
            (d) =>
              !d.deleted_at &&
              isDateWithinRange(d.donation_date, previousFyInfo.startDate, previousFyInfo.endDate)
          );

          const sum = selectedDonRows.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);
          const prevSum = prevDonRows.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);

          setFyDonations(selectedDonRows);
          setPrevFyDonations(prevDonRows);
          setTotalCollections(sum);
          setPrevTotalCollections(prevSum);
          setActiveDonationCount(selectedDonRows.length);
          setRecentDonations(selectedDonRows.slice(0, 5));

          if (isAdminOrAccountant) {
            const selectedExpRows = allExpData.filter(
              (e) =>
                !e.deleted_at &&
                isDateWithinRange(e.expense_date, selectedFyInfo.startDate, selectedFyInfo.endDate)
            );
            const prevExpRows = allExpData.filter(
              (e) =>
                !e.deleted_at &&
                isDateWithinRange(e.expense_date, previousFyInfo.startDate, previousFyInfo.endDate)
            );

            const expSum = selectedExpRows.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
            const prevExpSum = prevExpRows.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

            setFyExpenses(selectedExpRows);
            setPrevFyExpenses(prevExpRows);
            setTotalExpenses(expSum);
            setPrevTotalExpenses(prevExpSum);
            setActiveExpenseCount(selectedExpRows.length);
            setRecentExpenses(selectedExpRows.slice(0, 5));
          } else {
            setFyExpenses([]);
            setPrevFyExpenses([]);
            setTotalExpenses(0);
            setPrevTotalExpenses(0);
            setActiveExpenseCount(0);
            setRecentExpenses([]);
          }
        } else if (isMember && user) {
          const { data: link, error: linkError } = await client
            .from('member_account_links')
            .select('member_id, member:members(*)')
            .eq('church_id', activeChurch.id)
            .eq('user_id', user.id)
            .maybeSingle();

          if (linkError) throw linkError;
          if (cancelled) return;

          if (link) {
            const [memberTwoYearDonations, allFyDonations] = await Promise.all([
              fetchAllPages<DashboardDonationRow>((from, to) =>
                client
                  .from('donations')
                  .select(
                    'id, receipt_number, donation_date, amount, created_at, deleted_at, category:donation_categories(name)'
                  )
                  .eq('church_id', activeChurch.id)
                  .eq('member_id', link.member_id)
                  .is('deleted_at', null)
                  .gte('donation_date', previousFyInfo.startDate)
                  .lte('donation_date', selectedFyInfo.endDate)
                  .order('donation_date', { ascending: false })
                  .order('created_at', { ascending: false })
                  .order('id', { ascending: true })
                  .range(from, to)
              ),
              fetchAllPages<{
                member_id: string;
                amount: number | string;
                donation_date: string;
                deleted_at?: string | null;
                member?:
                  | {
                      full_name?: string | null;
                      membership_status?: string | null;
                    }
                  | Array<{
                      full_name?: string | null;
                      membership_status?: string | null;
                    }>
                  | null;
              }>((from, to) =>
                client
                  .from('donations')
                  .select(
                    'member_id, amount, donation_date, deleted_at, member:members(full_name, membership_status)'
                  )
                  .eq('church_id', activeChurch.id)
                  .is('deleted_at', null)
                  .gte('donation_date', selectedFyInfo.startDate)
                  .lte('donation_date', selectedFyInfo.endDate)
                  .order('id', { ascending: true })
                  .range(from, to)
              ),
            ]);

            if (cancelled) return;

            const selectedRows = memberTwoYearDonations.filter(
              (d) =>
                !d.deleted_at &&
                isDateWithinRange(d.donation_date, selectedFyInfo.startDate, selectedFyInfo.endDate)
            );
            const prevRows = memberTwoYearDonations.filter(
              (d) =>
                !d.deleted_at &&
                isDateWithinRange(d.donation_date, previousFyInfo.startDate, previousFyInfo.endDate)
            );

            const myTotal = selectedRows.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);
            const myPrevTotal = prevRows.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);

            setFyDonations(selectedRows);
            setPrevFyDonations(prevRows);
            setUserTotalGiving(myTotal);
            setPrevUserTotalGiving(myPrevTotal);
            setRecentDonations(selectedRows.slice(0, 5));

            const donorTotals = new Map<
              string,
              {
                memberId: string;
                memberName: string;
                totalAmount: number;
                isActive: boolean;
              }
            >();

            for (const d of allFyDonations) {
              if (
                d.deleted_at ||
                !isDateWithinRange(
                  d.donation_date,
                  selectedFyInfo.startDate,
                  selectedFyInfo.endDate
                )
              ) {
                continue;
              }
              const memberInfo = Array.isArray(d.member) ? d.member[0] : d.member;
              const isMemberActive = memberInfo?.membership_status === 'active';
              if (!isMemberActive) continue;

              const existing = donorTotals.get(d.member_id) || {
                memberId: d.member_id,
                memberName: memberInfo?.full_name || 'Member',
                totalAmount: 0,
                isActive: true,
              };
              existing.totalAmount += Number(d.amount) || 0;
              donorTotals.set(d.member_id, existing);
            }

            const ranked = calculateRankings(Array.from(donorTotals.values()));
            const meRank = ranked.find((r) => r.memberId === link.member_id);
            setUserRank(meRank ? meRank.rank : null);
          } else {
            setFyDonations([]);
            setPrevFyDonations([]);
            setUserTotalGiving(0);
            setPrevUserTotalGiving(0);
            setRecentDonations([]);
            setUserRank(null);
          }
        }
      } catch (err) {
        console.error('Dashboard load error:', err);
        if (!cancelled) {
          setLoadError(
            extractSupabaseErrorMessage(
              err,
              'Failed to load dashboard financial data. Please try again.'
            )
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void fetchDashboardData();
    return () => {
      cancelled = true;
    };
  }, [
    activeChurch,
    isStaff,
    isAdminOrAccountant,
    isMember,
    user,
    selectedFyInfo.startDate,
    selectedFyInfo.endDate,
    previousFyInfo.startDate,
    previousFyInfo.endDate,
  ]);

  const monthSummary = useMemo(
    () => computeCurrentMonthSummary(fyDonations),
    [fyDonations]
  );

  const prevSameMonthSummary = useMemo(() => {
    const prevRef = new Date();
    prevRef.setFullYear(prevRef.getFullYear() - 1);
    return computeCurrentMonthSummary(prevFyDonations, prevRef);
  }, [prevFyDonations]);

  const monthlyTrend = useMemo(
    () => buildMonthlyFyTrend(fyDonations, selectedFyInfo.startYear),
    [fyDonations, selectedFyInfo.startYear]
  );

  const peakCollectionMonth = useMemo(
    () =>
      monthlyTrend.reduce(
        (best, curr) => (!best || curr.totalAmount > best.totalAmount ? curr : best),
        monthlyTrend[0] || null
      ),
    [monthlyTrend]
  );

  const categoryBreakdown = useMemo(
    () => buildCategoryBreakdown(fyDonations),
    [fyDonations]
  );

  const monthlyCashFlow = useMemo(
    () =>
      isAdminOrAccountant
        ? buildMonthlyCashFlowTrend(fyDonations, fyExpenses, selectedFyInfo.startYear)
        : [],
    [isAdminOrAccountant, fyDonations, fyExpenses, selectedFyInfo.startYear]
  );

  const expenseCategoryBreakdown = useMemo(
    () => (isAdminOrAccountant ? buildExpenseCategoryBreakdown(fyExpenses) : []),
    [isAdminOrAccountant, fyExpenses]
  );

  const donationComparison = useMemo(
    () => buildMonthlyDonationComparison(fyDonations, prevFyDonations, selectedFyInfo.startYear),
    [fyDonations, prevFyDonations, selectedFyInfo.startYear]
  );

  const expenseComparison = useMemo(
    () =>
      isAdminOrAccountant
        ? buildMonthlyExpenseComparison(fyExpenses, prevFyExpenses, selectedFyInfo.startYear)
        : [],
    [isAdminOrAccountant, fyExpenses, prevFyExpenses, selectedFyInfo.startYear]
  );

  const cashFlowComparison = useMemo(
    () =>
      isAdminOrAccountant
        ? buildMonthlyCashFlowComparison(
            fyDonations,
            fyExpenses,
            prevFyDonations,
            prevFyExpenses,
            selectedFyInfo.startYear
          )
        : [],
    [isAdminOrAccountant, fyDonations, fyExpenses, prevFyDonations, prevFyExpenses, selectedFyInfo.startYear]
  );

  const netFyBalance = totalCollections - totalExpenses;
  const prevNetFyBalance = prevTotalCollections - prevTotalExpenses;

  const collectionsYoY = useMemo(
    () => computeYearOverYearDelta(totalCollections, prevTotalCollections),
    [totalCollections, prevTotalCollections]
  );
  const expensesYoY = useMemo(
    () => computeYearOverYearDelta(totalExpenses, prevTotalExpenses),
    [totalExpenses, prevTotalExpenses]
  );
  const netBalanceYoY = useMemo(
    () => computeYearOverYearDelta(netFyBalance, prevNetFyBalance),
    [netFyBalance, prevNetFyBalance]
  );
  const memberGivingYoY = useMemo(
    () => computeYearOverYearDelta(userTotalGiving, prevUserTotalGiving),
    [userTotalGiving, prevUserTotalGiving]
  );

  return (
    <div className="space-y-6">
      {/* Welcome Banner with Financial Year Selector */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-sky-950/40 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="text-sky-300 font-mono font-semibold">
              {selectedFyInfo.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium font-mono tabular-nums">
              {formatIndianDisplayDate(selectedFyInfo.startDate)} –{' '}
              {formatIndianDisplayDate(selectedFyInfo.endDate)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-400">Comparing vs {previousFyInfo.label}</span>
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Welcome back, {profile?.full_name || 'Member'}
          </h1>
          <p className="text-xs text-slate-400">
            Active Church: <strong className="text-slate-200">{activeChurch?.name}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
          <label className="flex items-center gap-2 bg-slate-950/90 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-300">
            <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-slate-400 whitespace-nowrap">Financial Year</span>
            <select
              aria-label="Financial Year"
              value={selectedFyInfo.fyCode}
              onChange={(e) => setSelectedFy(e.target.value)}
              className="bg-transparent text-white font-mono font-semibold focus:outline-none cursor-pointer pr-1"
            >
              {fyOptions.map((fy) => (
                <option key={fy.fyCode} value={fy.fyCode} className="bg-slate-900 text-white">
                  {fy.label}
                </option>
              ))}
            </select>
          </label>

          {isStaff && (
            <>
              {isAdminOrAccountant && (
                <button
                  type="button"
                  onClick={() => onNavigate('expenses')}
                  className="bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 font-semibold text-xs py-2.5 px-4 rounded-xl flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Wallet className="w-4 h-4" />
                  <span>Manage Expenses</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('record_donation')}
                className="bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs py-2.5 px-4 rounded-xl flex items-center gap-2 transition-colors shadow-lg shadow-sky-600/20 cursor-pointer whitespace-nowrap shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Record Donation</span>
              </button>
            </>
          )}
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="bg-rose-950/50 border border-rose-800/80 text-rose-200 rounded-2xl px-4 py-3 text-xs flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* STAFF METRICS */}
      {isStaff && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            isAdminOrAccountant ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
          } gap-4`}
        >
          {/* Total FY Collections */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
            <span className="text-xs text-slate-400 font-medium block">
              FY Collections ({selectedFyInfo.fyCode})
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
              {isLoading ? '—' : formatINR(totalCollections)}
            </div>
            <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
              {activeDonationCount} valid receipt{activeDonationCount === 1 ? '' : 's'} recorded
            </span>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
              vs {previousFyInfo.fyCode}: {formatINR(prevTotalCollections)}
              {formatYoYPercent(collectionsYoY.percentageChange) && (
                <span
                  className={`ml-1 font-semibold ${
                    (collectionsYoY.percentageChange || 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  ({formatYoYPercent(collectionsYoY.percentageChange)})
                </span>
              )}
            </span>
          </div>

          {/* FY Expenses & Net Balance (Strictly Admin & Accountant) */}
          {isAdminOrAccountant && (
            <>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
                <span className="text-xs text-slate-400 font-medium block">
                  FY Expenses ({selectedFyInfo.fyCode})
                </span>
                <div className="text-2xl font-bold font-mono tabular-nums text-amber-400">
                  {isLoading ? '—' : formatINR(totalExpenses)}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('expenses')}
                  className="text-[11px] text-sky-400 hover:text-sky-300 underline font-medium block cursor-pointer font-mono tabular-nums"
                >
                  {activeExpenseCount} active payment{activeExpenseCount === 1 ? '' : 's'} &rarr;
                </button>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                  vs {previousFyInfo.fyCode}: {formatINR(prevTotalExpenses)}
                  {formatYoYPercent(expensesYoY.percentageChange) && (
                    <span
                      className={`ml-1 font-semibold ${
                        (expensesYoY.percentageChange || 0) <= 0
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}
                    >
                      ({formatYoYPercent(expensesYoY.percentageChange)})
                    </span>
                  )}
                </span>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
                <span className="text-xs text-slate-400 font-medium block">
                  Net FY Balance (Collections &minus; Expenses)
                </span>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums ${
                    netFyBalance >= 0 ? 'text-sky-400' : 'text-rose-400'
                  }`}
                >
                  {isLoading ? '—' : formatINR(netFyBalance)}
                </div>
                <span className="text-[11px] text-slate-500 font-mono block">
                  {netFyBalance >= 0 ? 'Positive church surplus' : 'Outflows exceed collections'}
                </span>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                  vs {previousFyInfo.fyCode}: {formatINR(prevNetFyBalance)}
                  {formatYoYPercent(netBalanceYoY.percentageChange) && (
                    <span
                      className={`ml-1 font-semibold ${
                        (netBalanceYoY.percentageChange || 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      ({formatYoYPercent(netBalanceYoY.percentageChange)})
                    </span>
                  )}
                </span>
              </div>
            </>
          )}

          {/* This Month (when current FY) or Peak Month (when historical FY) */}
          {isViewingActiveFy ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
              <span className="text-xs text-slate-400 font-medium block">
                This Month ({monthSummary.monthLabel})
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-400">
                {isLoading ? '—' : formatINR(monthSummary.totalAmount)}
              </div>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
                {monthSummary.receiptCount} receipt{monthSummary.receiptCount === 1 ? '' : 's'} this
                month
              </span>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                vs {prevSameMonthSummary.monthLabel}: {formatINR(prevSameMonthSummary.totalAmount)}
              </span>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
              <span className="text-xs text-slate-400 font-medium block">
                Peak Month ({peakCollectionMonth?.fullLabel || selectedFyInfo.fyCode})
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-400">
                {isLoading ? '—' : formatINR(peakCollectionMonth?.totalAmount || 0)}
              </div>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
                {peakCollectionMonth?.receiptCount || 0} receipt
                {(peakCollectionMonth?.receiptCount || 0) === 1 ? '' : 's'} in peak month
              </span>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                Monthly avg: {formatINR(totalCollections / 12)}
              </span>
            </div>
          )}

          {/* Members Active & Inactive */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <span className="text-xs text-slate-400 font-medium block">
              Church Members
            </span>
            <div className="grid grid-cols-2 divide-x divide-slate-800">
              <div className="pr-3">
                <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                  {activeMemberCount}
                </div>
                <span className="text-[11px] text-slate-400 font-medium block mt-0.5">
                  Active
                </span>
              </div>
              <div className="pl-3">
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-300">
                  {inactiveMemberCount}
                </div>
                <span className="text-[11px] text-slate-400 font-medium block mt-0.5">
                  Inactive
                </span>
              </div>
            </div>
          </div>

          {/* Pending Approvals */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
            <span className="text-xs text-slate-400 font-medium block">
              Pending Approvals
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-400">
              {pendingRequests.length}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="text-[11px] text-sky-400 hover:text-sky-300 underline font-medium block cursor-pointer"
            >
              Review queue &rarr;
            </button>
          </div>
        </div>
      )}

      {/* MEMBER METRICS */}
      {isMember && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
            <span className="text-xs text-slate-400 font-medium block">
              My FY Contributions ({selectedFyInfo.fyCode})
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
              {isLoading ? '—' : formatINR(userTotalGiving)}
            </div>
            <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
              {fyDonations.length} receipt{fyDonations.length === 1 ? '' : 's'} in{' '}
              {selectedFyInfo.label}
            </span>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
              vs {previousFyInfo.fyCode}: {formatINR(prevUserTotalGiving)}
              {formatYoYPercent(memberGivingYoY.percentageChange) && (
                <span
                  className={`ml-1 font-semibold ${
                    (memberGivingYoY.percentageChange || 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  ({formatYoYPercent(memberGivingYoY.percentageChange)})
                </span>
              )}
            </span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
            <span className="text-xs text-slate-400 font-medium block">
              My Giving Rank
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-sky-400">
              {isLoading ? '—' : userRank ? `#${userRank}` : 'Not Ranked'}
            </div>
            <span className="text-[11px] text-slate-500 font-mono block">
              Competition ranking in {selectedFyInfo.label}
            </span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
            <span className="text-xs text-slate-400 font-medium block">
              Financial Statement
            </span>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="mt-1 w-full bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs py-2 px-4 rounded-xl border border-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
              <span>Download PDF Statement</span>
            </button>
          </div>
        </div>
      )}

      {/* ANALYTICS CHARTS WITH PAST FY DASHED LINE COMPARISON */}
      {(isStaff || isMember) && (
        <DashboardAnalytics
          fyLabel={selectedFyInfo.label}
          previousFyLabel={previousFyInfo.label}
          isMember={isMember}
          isLoading={isLoading}
          monthlyTrend={monthlyTrend}
          categoryBreakdown={categoryBreakdown}
          onRecordDonation={isStaff ? () => onNavigate('record_donation') : undefined}
          canViewExpenses={isAdminOrAccountant}
          monthlyCashFlow={monthlyCashFlow}
          expenseCategoryBreakdown={expenseCategoryBreakdown}
          onOpenExpenses={isAdminOrAccountant ? () => onNavigate('expenses') : undefined}
          donationComparison={donationComparison}
          expenseComparison={expenseComparison}
          cashFlowComparison={cashFlowComparison}
          previousTotalCollections={prevTotalCollections}
          previousTotalExpenses={prevTotalExpenses}
        />
      )}

      {/* Recent Transactions Tables */}
      <div className={`grid grid-cols-1 ${isAdminOrAccountant ? 'lg:grid-cols-2' : ''} gap-4`}>
        {/* Recent Receipts Table */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-white tracking-tight">
              {isMember
                ? `My Recent Receipts (${selectedFyInfo.fyCode})`
                : `Recent Valid Collections (${selectedFyInfo.fyCode})`}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(isMember ? 'reports' : 'donations')}
              className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium transition-colors cursor-pointer"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4 font-mono">Receipt #</th>
                  <th className="py-2.5 px-4">Date</th>
                  {!isMember && <th className="py-2.5 px-4">Member</th>}
                  <th className="py-2.5 px-4 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={isMember ? 3 : 4} className="py-6 text-center text-slate-500">
                      Loading recent records...
                    </td>
                  </tr>
                ) : recentDonations.length === 0 ? (
                  <tr>
                    <td colSpan={isMember ? 3 : 4} className="py-6 text-center text-slate-500">
                      No donations recorded for {selectedFyInfo.label} yet.
                    </td>
                  </tr>
                ) : (
                  recentDonations.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono font-medium text-sky-400 whitespace-nowrap">
                        {formatReceiptDisplay(d.receipt_number)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                        {d.donation_date}
                      </td>
                      {!isMember && (
                        <td className="py-2.5 px-4 font-medium text-white">
                          {(Array.isArray(d.member) ? d.member[0] : d.member)?.full_name || 'Member'}
                        </td>
                      )}
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-400">
                        {formatINR(Number(d.amount))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Expenses Table (Strictly Admin & Accountant) */}
        {isAdminOrAccountant && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-white tracking-tight">
                Recent Church Expenses ({selectedFyInfo.fyCode})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('expenses')}
                className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 font-medium transition-colors cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Payee</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4 text-right">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {isLoading ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        Loading recent expenses...
                      </td>
                    </tr>
                  ) : recentExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No expenses recorded for {selectedFyInfo.label} yet.
                      </td>
                    </tr>
                  ) : (
                    recentExpenses.map((e) => {
                      const catName = Array.isArray(e.category)
                        ? e.category[0]?.name
                        : e.category?.name;
                      return (
                        <tr key={e.id} className="hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                            {e.expense_date}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-white">
                            {e.payee_name}
                          </td>
                          <td className="py-2.5 px-4 text-slate-300">
                            {catName || 'Category'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-amber-400">
                            {formatINR(Number(e.amount))}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
