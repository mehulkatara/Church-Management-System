import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildFinancialYearInfo,
  parseFinancialYearStartYear,
} from './domain-logic';
import { fetchAllPages } from './supabase-pagination';

interface FyDiscoveryParams {
  client: SupabaseClient;
  table: 'donations' | 'expenses';
  dateColumn: 'donation_date' | 'expense_date';
  churchId: string;
  includeCancelled?: boolean;
  memberId?: string | null;
}

/**
 * Discovers the exact set of Indian Financial Year codes ("YYYY-YY") that have at least one
 * matching record in the given Supabase table, without filling empty intermediate gap years.
 * Uses O(years) indexed limit(1) range probes for normal multi-decade spans, falling back to
 * paginated scalar scanning for wide spans.
 */
async function discoverTableFinancialYears({
  client,
  table,
  dateColumn,
  churchId,
  includeCancelled = false,
  memberId = null,
}: FyDiscoveryParams): Promise<string[]> {
  const buildBaseQuery = () => {
    let q = client
      .from(table)
      .select(dateColumn)
      .eq('church_id', churchId);

    if (!includeCancelled) {
      q = q.is('deleted_at', null);
    }
    if (table === 'donations' && memberId) {
      q = q.eq('member_id', memberId);
    }
    return q;
  };

  const [{ data: minRows, error: minErr }, { data: maxRows, error: maxErr }] = await Promise.all([
    buildBaseQuery().order(dateColumn, { ascending: true }).limit(1),
    buildBaseQuery().order(dateColumn, { ascending: false }).limit(1),
  ]);

  if (minErr) throw minErr;
  if (maxErr) throw maxErr;

  const extractDateValue = (row: unknown): string | null => {
    if (!row || typeof row !== 'object') return null;
    const value = (row as Record<string, unknown>)[dateColumn];
    return typeof value === 'string' ? value : null;
  };

  const minDate = minRows && minRows.length > 0 ? extractDateValue(minRows[0]) : null;
  const maxDate = maxRows && maxRows.length > 0 ? extractDateValue(maxRows[0]) : null;

  const minStartYear = parseFinancialYearStartYear(minDate);
  const maxStartYear = parseFinancialYearStartYear(maxDate);

  if (minStartYear === null || maxStartYear === null) {
    return [];
  }

  const startYearsWithData = new Set<number>([minStartYear, maxStartYear]);
  const span = maxStartYear - minStartYear;

  if (span > 1 && span <= 40) {
    const intermediateYears: number[] = [];
    for (let yr = minStartYear + 1; yr < maxStartYear; yr++) {
      intermediateYears.push(yr);
    }

    const probeResults = await Promise.all(
      intermediateYears.map(async (yr) => {
        const fy = buildFinancialYearInfo(yr);
        const { data, error } = await buildBaseQuery()
          .gte(dateColumn, fy.startDate)
          .lte(dateColumn, fy.endDate)
          .limit(1);
        if (error) throw error;
        return data && data.length > 0 ? yr : null;
      })
    );

    for (const yr of probeResults) {
      if (yr !== null) {
        startYearsWithData.add(yr);
      }
    }
  } else if (span > 40) {
    const rows = await fetchAllPages<Record<string, unknown>>((from, to) =>
      buildBaseQuery()
        .order(dateColumn, { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    for (const row of rows) {
      const startYear = parseFinancialYearStartYear(extractDateValue(row));
      if (startYear !== null) {
        startYearsWithData.add(startYear);
      }
    }
  }

  return Array.from(startYearsWithData)
    .sort((a, b) => b - a)
    .map((yr) => buildFinancialYearInfo(yr).fyCode);
}

export async function discoverDonationFinancialYearInputs(
  client: SupabaseClient,
  churchId: string,
  options: { includeCancelled?: boolean; memberId?: string | null } = {}
): Promise<string[]> {
  return discoverTableFinancialYears({
    client,
    table: 'donations',
    dateColumn: 'donation_date',
    churchId,
    includeCancelled: options.includeCancelled,
    memberId: options.memberId,
  });
}

export async function discoverExpenseFinancialYearInputs(
  client: SupabaseClient,
  churchId: string,
  options: { includeCancelled?: boolean } = {}
): Promise<string[]> {
  return discoverTableFinancialYears({
    client,
    table: 'expenses',
    dateColumn: 'expense_date',
    churchId,
    includeCancelled: options.includeCancelled,
  });
}
