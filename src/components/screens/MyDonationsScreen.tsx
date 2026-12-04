import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase, supabaseConfig } from '../../lib/supabase';
import { fetchAllPages } from '../../lib/supabase-pagination';
import { discoverDonationFinancialYearInputs } from '../../lib/financial-year-discovery';
import { exportFinancialReportPdf, type PdfTableColumn } from '../../lib/pdf-report-renderer';
import type { Donation, DonationRevision, Member } from '../../types/database';
import {
  getFinancialYear,
  buildFinancialYearInfo,
  buildDynamicFinancialYearOptions,
  resolveActiveFinancialYearSelection,
  isDateWithinRange,
  formatIndianDisplayDate,
  formatINR,
  formatReceiptDisplay,
  matchesReceiptSearch,
  computeCurrentMonthSummary,
  computeYearOverYearDelta,
  extractSupabaseErrorMessage,
  buildMonthlyFyTrend,
  buildCategoryBreakdown,
  buildMonthlyDonationComparison,
  sanitizeExcelCell,
} from '../../lib/domain-logic';
import { DashboardAnalytics } from '../dashboard/DashboardAnalytics';
import { MemberDashboardLeaderboard } from '../dashboard/MemberDashboardLeaderboard';
import { Modal } from '../common/Modals';
import * as XLSX from 'xlsx';
import {
  Calendar,
  Download,
  FileSpreadsheet,
  Receipt,
  Search,
  Eye,
  AlertCircle,
  CheckCircle,
  History,
  UserCheck,
  Loader2,
  Info,
} from 'lucide-react';

interface MyDonationsViewProps {
  embedded?: boolean;
}

type PersonalDonationRow = Donation;

function formatYoYPercent(pct: number | null): string | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  if (pct > 0) return `+${pct.toFixed(1)}%`;
  if (pct < 0) return `-${Math.abs(pct).toFixed(1)}%`;
  return '0.0%';
}

function buildPreviewPersonalDonations(
  churchId: string,
  member: Member,
  startYear: number
): { currentRows: PersonalDonationRow[]; prevRows: PersonalDonationRow[] } {
  const mkCategory = (id: string, name: string) => ({
    id,
    church_id: churchId,
    name,
    is_active: true,
    created_at: new Date().toISOString(),
  });
  const mkAccount = (id: string, account_name: string, account_type: 'cash' | 'bank') => ({
    id,
    church_id: churchId,
    account_name,
    account_type,
    bank_name: account_type === 'bank' ? 'State Bank of India' : null,
    account_number_mask: account_type === 'bank' ? '•••• 4821' : null,
    is_active: true,
    created_at: new Date().toISOString(),
  });

  const tithe = mkCategory('cat-tithe', 'Tithe');
  const building = mkCategory('cat-building', 'Building Fund');
  const thanksgiving = mkCategory('cat-thanksgiving', 'Thanksgiving Offering');
  const cashAcc = mkAccount('acc-cash', 'Church Offering Cash', 'cash');
  const bankAcc = mkAccount('acc-bank', 'SBI Main Trust Account', 'bank');

  const mkRow = (
    id: string,
    fyYear: number,
    month: number,
    day: number,
    receiptNo: number,
    amount: number,
    category: ReturnType<typeof mkCategory>,
    account: ReturnType<typeof mkAccount>,
    paymentMethod: 'Cash' | 'UPI' | 'Bank Transfer'
  ): PersonalDonationRow => {
    const calYear = month >= 4 ? fyYear : fyYear + 1;
    const dateStr = `${calYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const fyEndShort = String(fyYear + 1).slice(-2);
    const fullReceipt = `GBC-CHN/${fyYear}-${fyEndShort}/${receiptNo}`;
    return {
      id,
      church_id: churchId,
      member_id: member.id,
      donation_date: dateStr,
      category_id: category.id,
      receiving_account_id: account.id,
      amount,
      payment_method: paymentMethod,
      payment_reference: paymentMethod === 'Cash' ? null : `UTR${calYear}${receiptNo}`,
      receipt_number: fullReceipt,
      notes: null,
      idempotency_key: null,
      created_at: `${dateStr}T09:30:00Z`,
      created_by: 'u-accountant-001',
      updated_at: `${dateStr}T09:30:00Z`,
      updated_by: 'u-accountant-001',
      deleted_at: null,
      deleted_by: null,
      deletion_reason: null,
      member,
      category,
      receiving_account: account,
    };
  };

  const currentRows: PersonalDonationRow[] = [
    mkRow('pd-cur-1', startYear, 4, 7, 108, 2500, tithe, cashAcc, 'Cash'),
    mkRow('pd-cur-2', startYear, 7, 14, 214, 1500, thanksgiving, bankAcc, 'UPI'),
    mkRow('pd-cur-3', startYear, 10, 6, 309, 2000, tithe, bankAcc, 'Bank Transfer'),
    mkRow('pd-cur-4', startYear, 11, 17, 412, 1500, building, bankAcc, 'UPI'),
  ];

  const prevRows: PersonalDonationRow[] = [
    mkRow('pd-prev-1', startYear - 1, 5, 12, 85, 2000, tithe, cashAcc, 'Cash'),
    mkRow('pd-prev-2', startYear - 1, 9, 8, 176, 1500, thanksgiving, bankAcc, 'UPI'),
    mkRow('pd-prev-3', startYear - 1, 12, 22, 294, 2000, building, bankAcc, 'Bank Transfer'),
  ];

  return { currentRows, prevRows };
}

export const MyDonationsView: React.FC<MyDonationsViewProps> = ({ embedded = false }) => {
  const { activeChurch, user, profile } = useAuth();

  const activeCurrentFy = useMemo(() => getFinancialYear(new Date()), []);
  const [discoveredFyInputs, setDiscoveredFyInputs] = useState<string[]>([]);
  const fyOptions = useMemo(
    () => buildDynamicFinancialYearOptions(discoveredFyInputs),
    [discoveredFyInputs]
  );
  const [selectedFy, setSelectedFy] = useState(() => getFinancialYear(new Date()).fyCode);
  const hasUserSelectedFyRef = useRef(false);

  const selectedFyInfo = useMemo(
    () => fyOptions.find((f) => f.fyCode === selectedFy) || fyOptions[0] || activeCurrentFy,
    [fyOptions, selectedFy, activeCurrentFy]
  );
  const previousFyInfo = useMemo(
    () => buildFinancialYearInfo(selectedFyInfo.startYear - 1),
    [selectedFyInfo.startYear]
  );
  const isViewingActiveFy = selectedFyInfo.fyCode === activeCurrentFy.fyCode;

  const [linkedMember, setLinkedMember] = useState<Member | null>(null);
  const [isUnlinked, setIsUnlinked] = useState(false);
  const [fyDonations, setFyDonations] = useState<PersonalDonationRow[]>([]);
  const [prevFyDonations, setPrevFyDonations] = useState<PersonalDonationRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Table Filters
  const [searchReceipt, setSearchReceipt] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');

  // Receipt Details Modal
  const [selectedDonation, setSelectedDonation] = useState<PersonalDonationRow | null>(null);
  const [revisions, setRevisions] = useState<DonationRevision[]>([]);
  const [isLoadingRevisions, setIsLoadingRevisions] = useState(false);

  // Export feedback
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Reset state when switching churches
  useEffect(() => {
    hasUserSelectedFyRef.current = false;
    setSelectedFy(getFinancialYear(new Date()).fyCode);
    setDiscoveredFyInputs([]);
    setLinkedMember(null);
    setIsUnlinked(false);
    setSearchReceipt('');
    setSelectedCategoryId('');
    setExportMessage(null);
  }, [activeChurch?.id]);

  // Discover member link and personal donation Financial Years
  useEffect(() => {
    if (!activeChurch) {
      setLinkedMember(null);
      setDiscoveredFyInputs([]);
      setIsLoading(false);
      return;
    }

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    const isPreviewMode = !supabaseConfig.isConfigured || !supabase || Boolean(storedPersona);

    if (isPreviewMode) {
      const nowIso = new Date().toISOString();
      const previewMember: Member = {
        id: 'u-member-002',
        church_id: activeChurch.id,
        member_number: 'GBC-CHN-2',
        full_name: profile?.full_name || user?.user_metadata?.full_name || 'Church Member',
        contact_phone: profile?.phone || '9840012345',
        village_name: 'Tambaram',
        gender: 'male',
        date_of_birth: '1992-05-14',
        joining_date: '2021-01-10',
        membership_status: 'active',
        created_at: nowIso,
        updated_at: nowIso,
        created_by: null,
        updated_by: null,
      };
      setLinkedMember(previewMember);
      setIsUnlinked(false);
      setDiscoveredFyInputs([activeCurrentFy.fyCode, previousFyInfo.fyCode]);
      return;
    }

    if (!supabase || !user) {
      setIsLoading(false);
      return;
    }

    const client = supabase;
    let cancelled = false;

    const loadMemberLinkAndFys = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const { data: linkData, error: linkError } = await client
          .from('member_account_links')
          .select('member_id, member:members(*)')
          .eq('church_id', activeChurch.id)
          .eq('user_id', user.id)
          .maybeSingle();

        if (linkError) throw linkError;
        if (cancelled) return;

        if (!linkData?.member_id || !linkData.member) {
          setLinkedMember(null);
          setIsUnlinked(true);
          setDiscoveredFyInputs([]);
          setFyDonations([]);
          setPrevFyDonations([]);
          setIsLoading(false);
          return;
        }

        const resolvedMember = linkData.member as unknown as Member;
        setLinkedMember(resolvedMember);
        setIsUnlinked(false);

        const discovered = await discoverDonationFinancialYearInputs(client, activeChurch.id, {
          includeCancelled: false,
          memberId: linkData.member_id,
        });

        if (cancelled) return;

        setDiscoveredFyInputs(discovered);
        const nextOptions = buildDynamicFinancialYearOptions(discovered);
        setSelectedFy((prev) =>
          resolveActiveFinancialYearSelection({
            currentSelection: prev,
            hasUserSelected: hasUserSelectedFyRef.current,
            fyOptions: nextOptions,
            discoveredFyInputs: discovered,
          })
        );
      } catch (err) {
        console.error('Error loading personal member link:', err);
        if (!cancelled) {
          setLoadError(
            extractSupabaseErrorMessage(
              err,
              'Unable to load your linked church member profile.'
            )
          );
          setIsLoading(false);
        }
      }
    };

    void loadMemberLinkAndFys();
    return () => {
      cancelled = true;
    };
  }, [activeChurch, user, profile?.full_name, profile?.phone, activeCurrentFy.fyCode]);

  // Fetch 2-FY personal donations once linkedMember is resolved
  useEffect(() => {
    if (!activeChurch || !linkedMember) {
      return;
    }

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    const isPreviewMode = !supabaseConfig.isConfigured || !supabase || Boolean(storedPersona);

    if (isPreviewMode) {
      const { currentRows, prevRows } = buildPreviewPersonalDonations(
        activeChurch.id,
        linkedMember,
        selectedFyInfo.startYear
      );
      setFyDonations(currentRows);
      setPrevFyDonations(prevRows);
      setLoadError(null);
      setIsLoading(false);
      return;
    }

    if (!supabase) {
      setIsLoading(false);
      return;
    }

    const client = supabase;
    let cancelled = false;

    const fetchPersonalDonations = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const twoYearRows = await fetchAllPages<PersonalDonationRow>((from, to) =>
          client
            .from('donations')
            .select(`
              *,
              member:members(*),
              category:donation_categories(*),
              receiving_account:receiving_accounts(*)
            `)
            .eq('church_id', activeChurch.id)
            .eq('member_id', linkedMember.id)
            .is('deleted_at', null)
            .gte('donation_date', previousFyInfo.startDate)
            .lte('donation_date', selectedFyInfo.endDate)
            .order('donation_date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)
        );

        if (cancelled) return;

        const currentRows = twoYearRows.filter(
          (d) =>
            !d.deleted_at &&
            isDateWithinRange(d.donation_date, selectedFyInfo.startDate, selectedFyInfo.endDate)
        );
        const prevRows = twoYearRows.filter(
          (d) =>
            !d.deleted_at &&
            isDateWithinRange(d.donation_date, previousFyInfo.startDate, previousFyInfo.endDate)
        );

        setFyDonations(currentRows);
        setPrevFyDonations(prevRows);
      } catch (err) {
        console.error('Error loading personal donations:', err);
        if (!cancelled) {
          setLoadError(
            extractSupabaseErrorMessage(
              err,
              'Failed to load your personal donation history. Please try again.'
            )
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void fetchPersonalDonations();
    return () => {
      cancelled = true;
    };
  }, [
    activeChurch,
    linkedMember,
    selectedFyInfo.startYear,
    selectedFyInfo.startDate,
    selectedFyInfo.endDate,
    previousFyInfo.startDate,
    previousFyInfo.endDate,
  ]);

  const userTotalGiving = useMemo(
    () => fyDonations.reduce((sum, d) => sum + (Number(d.amount) || 0), 0),
    [fyDonations]
  );

  const prevUserTotalGiving = useMemo(
    () => prevFyDonations.reduce((sum, d) => sum + (Number(d.amount) || 0), 0),
    [prevFyDonations]
  );

  const memberGivingYoY = useMemo(
    () => computeYearOverYearDelta(userTotalGiving, prevUserTotalGiving),
    [userTotalGiving, prevUserTotalGiving]
  );

  const monthSummary = useMemo(() => computeCurrentMonthSummary(fyDonations), [fyDonations]);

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

  const donationComparison = useMemo(
    () => buildMonthlyDonationComparison(fyDonations, prevFyDonations, selectedFyInfo.startYear),
    [fyDonations, prevFyDonations, selectedFyInfo.startYear]
  );

  const availableCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of fyDonations) {
      if (d.category_id && d.category?.name) {
        map.set(d.category_id, d.category.name);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [fyDonations]);

  const filteredDonations = useMemo(() => {
    return fyDonations.filter((d) => {
      if (selectedCategoryId && d.category_id !== selectedCategoryId) return false;
      if (searchReceipt.trim()) {
        const q = searchReceipt.trim().toLowerCase();
        const receiptMatches = matchesReceiptSearch(d.receipt_number, searchReceipt);
        const categoryMatches = (d.category?.name || '').toLowerCase().includes(q);
        const refMatches = (d.payment_reference || '').toLowerCase().includes(q);
        if (!receiptMatches && !categoryMatches && !refMatches) return false;
      }
      return true;
    });
  }, [fyDonations, selectedCategoryId, searchReceipt]);

  const filteredTotal = useMemo(
    () => filteredDonations.reduce((sum, d) => sum + (Number(d.amount) || 0), 0),
    [filteredDonations]
  );

  const handleOpenDetails = async (donation: PersonalDonationRow) => {
    setSelectedDonation(donation);
    setRevisions([]);

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    if (!supabase || !supabaseConfig.isConfigured || Boolean(storedPersona)) {
      return;
    }

    setIsLoadingRevisions(true);
    try {
      const { data } = await supabase
        .from('donation_revisions')
        .select('*')
        .eq('donation_id', donation.id)
        .order('revision_number', { ascending: true });
      setRevisions((data || []) as DonationRevision[]);
    } catch (err) {
      console.error('Error loading personal receipt revisions:', err);
    } finally {
      setIsLoadingRevisions(false);
    }
  };

  const handleDownloadStatementPdf = async () => {
    if (!activeChurch) return;
    setIsExporting(true);
    setExportMessage(null);

    try {
      const churchName = activeChurch.name || 'Church';
      const genDate = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
      const columns: PdfTableColumn[] = [
        { header: 'Receipt #', widthMm: 22, align: 'left' },
        { header: 'Date', widthMm: 24, align: 'left' },
        { header: 'Category', widthMm: 52, align: 'left' },
        { header: 'Method / Account', widthMm: 58, align: 'left' },
        { header: 'Amount (INR)', widthMm: 30, align: 'right' },
      ];
      const rows = filteredDonations.map((d) => [
        formatReceiptDisplay(d.receipt_number),
        d.donation_date,
        d.category?.name || 'Category',
        `${d.payment_method}${d.receiving_account?.account_name ? ` (${d.receiving_account.account_name})` : ''}`,
        Number(d.amount).toFixed(2),
      ]);
      const footerRow = ['Total Contributions', '', '', '', Number(filteredTotal).toFixed(2)];
      const safeMember = (linkedMember?.member_number || 'member').replace(/\s+/g, '_');
      const fileName = `${churchName.replace(/\s+/g, '_')}_My_Statement_${safeMember}_${selectedFyInfo.fyCode}.pdf`;

      await exportFinancialReportPdf({
        churchName,
        reportTitle: `Personal Member Statement — ${linkedMember?.full_name || profile?.full_name || 'Member'}`,
        periodLabel: `${selectedFyInfo.label} (${formatIndianDisplayDate(selectedFyInfo.startDate)} to ${formatIndianDisplayDate(selectedFyInfo.endDate)})`,
        generatedAt: genDate,
        columns,
        rows,
        footerRow,
        fileName,
      });

      setExportMessage(`Successfully downloaded personal PDF statement: ${fileName}`);
    } catch (err) {
      console.error('Error exporting personal PDF statement:', err);
      setExportMessage('Failed to generate personal PDF statement.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportExcel = () => {
    if (!activeChurch) return;
    setIsExporting(true);
    setExportMessage(null);

    try {
      const churchName = activeChurch.name || 'Church';
      const exportRows = filteredDonations.map((d) => ({
        'Receipt Number': sanitizeExcelCell(formatReceiptDisplay(String(d.receipt_number))),
        'Donation Date': sanitizeExcelCell(d.donation_date),
        'Member Number': sanitizeExcelCell(linkedMember?.member_number || ''),
        'Member Name': sanitizeExcelCell(linkedMember?.full_name || profile?.full_name || ''),
        Category: sanitizeExcelCell(d.category?.name || ''),
        'Amount (INR)': Number(d.amount),
        'Payment Method': sanitizeExcelCell(d.payment_method),
        'Receiving Account': sanitizeExcelCell(d.receiving_account?.account_name || ''),
        Reference: sanitizeExcelCell(d.payment_reference || ''),
      }));

      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'My Donations');
      const safeMember = (linkedMember?.member_number || 'member').replace(/\s+/g, '_');
      const fileName = `${churchName.replace(/\s+/g, '_')}_My_Donations_${safeMember}_${selectedFyInfo.fyCode}.xlsx`;
      XLSX.writeFile(wb, fileName);
      setExportMessage(`Successfully exported personal Excel statement: ${fileName}`);
    } catch (err) {
      console.error('Error exporting personal Excel statement:', err);
      setExportMessage('Failed to export personal Excel statement.');
    } finally {
      setIsExporting(false);
    }
  };

  if (isUnlinked) {
    return (
      <div className="space-y-6">
        {!embedded && (
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <Receipt className="w-5 h-5 text-sky-400" />
              <span>My Donations</span>
            </h1>
            <p className="text-xs text-slate-400">
              Personal member giving summary, receipts, and annual statements for{' '}
              <strong className="text-slate-200">{activeChurch?.name}</strong>
            </p>
          </div>
        )}

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 flex items-start gap-3.5 text-xs">
          <Info className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold text-white">No Linked Church Member Record Found</h2>
            <p className="text-slate-400 leading-relaxed max-w-2xl">
              Your login account for <strong className="text-slate-200">{activeChurch?.name}</strong> is
              currently assigned a staff role without a linked personal church member profile. Personal
              contributions, receipts, and member leaderboard rankings will appear here automatically once
              your account is linked to your member record in this church.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Personal Member Header & Actions */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-sky-950/40 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 font-semibold text-[11px]">
              <UserCheck className="w-3.5 h-3.5" />
              <span>Personal Member View</span>
            </span>
            {linkedMember && (
              <>
                <span className="font-mono text-sky-400 font-semibold">
                  {linkedMember.member_number}
                </span>
                {linkedMember.village_name && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{linkedMember.village_name}</span>
                  </>
                )}
              </>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            {linkedMember?.full_name || profile?.full_name || 'My Donations'}
          </h2>
          <p className="text-xs text-slate-400">
            Personal contributions in <strong className="text-slate-200">{activeChurch?.name}</strong>{' '}
            &middot;{' '}
            <span className="font-mono">
              {formatIndianDisplayDate(selectedFyInfo.startDate)} –{' '}
              {formatIndianDisplayDate(selectedFyInfo.endDate)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
          <label className="flex items-center gap-2 bg-slate-950/90 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-300">
            <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-slate-400 whitespace-nowrap">Financial Year</span>
            <select
              aria-label="Personal Financial Year"
              value={selectedFyInfo.fyCode}
              onChange={(e) => {
                hasUserSelectedFyRef.current = true;
                setSelectedFy(e.target.value);
              }}
              className="bg-transparent text-white font-mono font-semibold focus:outline-none cursor-pointer pr-1"
            >
              {fyOptions.map((fy) => (
                <option key={fy.fyCode} value={fy.fyCode} className="bg-slate-900 text-white">
                  {fy.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => void handleDownloadStatementPdf()}
            disabled={isExporting || isLoading}
            className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-colors shadow-lg shadow-sky-600/20 cursor-pointer whitespace-nowrap"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Download Statement (PDF)</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isExporting || isLoading}
            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel (.xlsx)</span>
          </button>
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

      {exportMessage && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{exportMessage}</span>
        </div>
      )}

      {/* Personal Metrics Grid (Mirrors Member Dashboard) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs text-slate-400 font-medium block">
            My FY Contributions ({selectedFyInfo.fyCode})
          </span>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {isLoading ? '—' : formatINR(userTotalGiving)}
          </div>
          <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
            {fyDonations.length} valid receipt{fyDonations.length === 1 ? '' : 's'} in{' '}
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

        {isViewingActiveFy ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
            <span className="text-xs text-slate-400 font-medium block">
              My Giving This Month ({monthSummary.monthLabel})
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
              Peak Personal Month ({peakCollectionMonth?.fullLabel || selectedFyInfo.fyCode})
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-sky-400">
              {isLoading ? '—' : formatINR(peakCollectionMonth?.totalAmount || 0)}
            </div>
            <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
              {peakCollectionMonth?.receiptCount || 0} receipt
              {(peakCollectionMonth?.receiptCount || 0) === 1 ? '' : 's'} in peak month
            </span>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
              Monthly avg: {formatINR(userTotalGiving / 12)}
            </span>
          </div>
        )}
      </div>

      {/* Personal Giving Charts */}
      <DashboardAnalytics
        fyLabel={selectedFyInfo.label}
        previousFyLabel={previousFyInfo.label}
        isMember={true}
        isLoading={isLoading}
        monthlyTrend={monthlyTrend}
        categoryBreakdown={categoryBreakdown}
        canViewExpenses={false}
        donationComparison={donationComparison}
        previousTotalCollections={prevUserTotalGiving}
      />

      {/* Personal Receipts Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 sm:px-5 border-b border-slate-800 bg-slate-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white tracking-tight">
              My Personal Receipts ({selectedFyInfo.fyCode})
            </h3>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums">
              {filteredDonations.length} receipt{filteredDonations.length === 1 ? '' : 's'} &bull; Total:{' '}
              <strong className="text-emerald-400">{formatINR(filteredTotal)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchReceipt}
                onChange={(e) => setSearchReceipt(e.target.value)}
                placeholder="Search receipt or category..."
                className="bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 w-48 sm:w-56"
              />
            </div>

            {availableCategories.length > 1 && (
              <select
                aria-label="Filter personal donations by category"
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
              >
                <option value="">All Categories</option>
                {availableCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                <th className="py-3 px-4 font-mono">Receipt #</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Method / Account</th>
                <th className="py-3 px-4 text-right">Amount (₹)</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Loading your donation receipts...
                  </td>
                </tr>
              ) : filteredDonations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 space-y-2">
                    <div>No personal donations recorded for {selectedFyInfo.label}.</div>
                    {(searchReceipt || selectedCategoryId) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchReceipt('');
                          setSelectedCategoryId('');
                        }}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium cursor-pointer"
                      >
                        Clear Filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredDonations.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-sky-400 whitespace-nowrap">
                      {formatReceiptDisplay(d.receipt_number)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {d.donation_date}
                    </td>
                    <td className="py-3 px-4">
                      <span className="bg-slate-800 text-slate-300 px-2 py-0.5 rounded text-[11px] border border-slate-700">
                        {d.category?.name || 'Category'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-white font-medium">{d.payment_method}</span>
                      {d.receiving_account?.account_name && (
                        <span className="block text-[10px] text-slate-400">
                          {d.receiving_account.account_name}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-400 whitespace-nowrap">
                      {formatINR(Number(d.amount))}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleOpenDetails(d)}
                        title="View Receipt Details"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Member View Leaderboard Standing */}
      {activeChurch && (
        <MemberDashboardLeaderboard
          churchId={activeChurch.id}
          fyLabel={selectedFyInfo.label}
          startDate={selectedFyInfo.startDate}
          endDate={selectedFyInfo.endDate}
        />
      )}

      {/* Read-Only Receipt Details Modal */}
      {selectedDonation && (
        <Modal
          isOpen={Boolean(selectedDonation)}
          onClose={() => setSelectedDonation(null)}
          title={`Personal Receipt #${formatReceiptDisplay(selectedDonation.receipt_number)}`}
          maxWidth="lg"
        >
          <div className="space-y-5 text-xs">
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 grid grid-cols-2 gap-3">
              <div>
                <span className="text-slate-500 block">Receipt Number</span>
                <span className="font-mono font-bold text-sky-400 text-sm">
                  {formatReceiptDisplay(selectedDonation.receipt_number)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Donation Amount</span>
                <span className="font-mono font-bold text-emerald-400 text-sm">
                  {formatINR(Number(selectedDonation.amount))}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Member</span>
                <span className="text-white font-medium">
                  {linkedMember?.full_name || profile?.full_name}
                  {linkedMember?.member_number ? ` (${linkedMember.member_number})` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Donation Date</span>
                <span className="text-slate-300 font-mono">{selectedDonation.donation_date}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Category</span>
                <span className="text-slate-300">{selectedDonation.category?.name || 'Category'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Receiving Account</span>
                <span className="text-slate-300">
                  {selectedDonation.receiving_account?.account_name || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Payment Method</span>
                <span className="text-slate-300">{selectedDonation.payment_method}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Reference</span>
                <span className="text-slate-300 font-mono">
                  {selectedDonation.payment_reference || 'None'}
                </span>
              </div>
            </div>

            {selectedDonation.notes && (
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-500 block mb-0.5">Notes</span>
                <span className="text-slate-200">{selectedDonation.notes}</span>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="font-semibold text-white flex items-center gap-2">
                <History className="w-4 h-4 text-sky-400" />
                <span>Revision History</span>
              </h4>
              {isLoadingRevisions ? (
                <p className="text-slate-500">Loading revisions...</p>
              ) : revisions.length === 0 ? (
                <p className="text-slate-500">Original receipt record (no modifications).</p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-1 text-[11px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-sky-300">
                          Rev #{rev.revision_number} &bull; {rev.change_type.toUpperCase()}
                        </span>
                        <span className="text-slate-500 font-mono">
                          {new Date(rev.created_at).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="text-slate-400">
                        Reason: <span className="text-slate-200">{rev.reason}</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setSelectedDonation(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export const MyDonationsScreen: React.FC = () => {
  return <MyDonationsView embedded={false} />;
};
