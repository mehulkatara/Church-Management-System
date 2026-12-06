/**
 * Pure domain logic for Church Management System
 * Decoupled, fully unit-tested business rules & validations.
 */

export type UserRole = 'platform_admin' | 'accountant' | 'analytics' | 'collector' | 'member';
export type MembershipStatus = 'active' | 'inactive';
export type Gender = 'male' | 'female' | 'other' | 'prefer_not_to_say';

export interface FinancialYearInfo {
  fyCode: string; // e.g. "2026-27"
  label: string; // e.g. "FY 2026–27"
  startDate: string; // "2026-04-01"
  endDate: string; // "2027-03-31"
  startYear: number;
  endYear: number;
}

/**
 * Normalizes a receipt number for case-insensitive, whitespace-trimmed uniqueness comparison.
 */
export function normalizeReceiptNumber(raw: string): string {
  if (!raw) return '';
  return raw.trim().toLowerCase();
}

/**
 * Builds the locked automatic receipt prefix from church code and Indian Financial Year
 * derived from the donation date: UPPER(CHURCH_CODE)/YYYY-YY/
 */
export function buildAutoReceiptPrefix(
  churchCode: string | null | undefined,
  donationDate: string | Date
): string {
  const cleanCode = (churchCode || 'CHURCH').trim().toUpperCase() || 'CHURCH';
  const fyCode = getFinancialYear(donationDate || new Date()).fyCode;
  return `${cleanCode}/${fyCode}/`;
}

/**
 * Builds the uppercase church code member ID prefix: UPPER(CHURCH_CODE)-
 * Example: "ABC-"
 */
export function buildChurchMemberPrefix(churchCode: string | null | undefined): string {
  const cleanCode = (churchCode || 'CHURCH').trim().toUpperCase() || 'CHURCH';
  return `${cleanCode}-`;
}

/**
 * Computes the next sequential church-code-prefixed member number (e.g. ABC-1, ABC-2)
 * using plain positive integers without leading zeros.
 * Existing legacy M-0001 member numbers are ignored so the church-code series starts at 1.
 */
export function computeNextChurchMemberNumber(
  churchCode: string | null | undefined,
  existingMemberNumbers: Array<string | null | undefined>
): string {
  const prefix = buildChurchMemberPrefix(churchCode);
  let maxSeq = 0;
  const taken = new Set<string>();

  for (const raw of existingMemberNumbers) {
    if (!raw || typeof raw !== 'string') continue;
    const upper = raw.trim().toUpperCase();
    if (!upper) continue;
    taken.add(upper);

    if (upper.startsWith(prefix)) {
      const suffix = upper.slice(prefix.length);
      if (/^[1-9][0-9]*$/.test(suffix)) {
        const parsed = Number(suffix);
        if (Number.isSafeInteger(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }
  }

  let nextSeq = maxSeq + 1;
  while (taken.has(`${prefix}${nextSeq}`)) {
    nextSeq += 1;
  }

  return `${prefix}${nextSeq}`;
}

/**
 * Sanitizes receipt number input to digits only and strips all leading zeros.
 * Handles accidental pastes containing slashes by extracting the trailing segment first.
 */
export function sanitizeReceiptDigitsInput(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const segment = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  const digitsOnly = segment.replace(/\D/g, '').slice(0, 20);
  return digitsOnly.replace(/^0+/, '');
}

/**
 * Validates the user-entered receipt number (positive integer digits only, no leading zeros).
 */
export function validateNumericReceiptSuffix(raw: string | undefined | null): {
  valid: boolean;
  error?: string;
  numericValue: string;
} {
  if (!raw || typeof raw !== 'string') {
    return { valid: false, error: 'Receipt number is required.', numericValue: '' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Receipt number cannot be blank.', numericValue: '' };
  }
  if (!/^[0-9]+$/.test(trimmed)) {
    return { valid: false, error: 'Receipt number must contain digits (0-9) only.', numericValue: '' };
  }
  if (trimmed.length > 20) {
    return { valid: false, error: 'Receipt number cannot exceed 20 digits.', numericValue: '' };
  }
  const stripped = trimmed.replace(/^0+/, '');
  if (!stripped) {
    return { valid: false, error: 'Receipt number must be greater than zero.', numericValue: '' };
  }
  return { valid: true, numericValue: stripped };
}

/**
 * Combines church code, donation date financial year, and positive numeric suffix
 * into the canonical receipt identifier and lowercase uniqueness key.
 */
export function buildFullReceiptNumber(
  churchCode: string | null | undefined,
  donationDate: string | Date,
  rawDigits: string | undefined | null
): {
  valid: boolean;
  error?: string;
  prefix: string;
  numericValue: string;
  fullReceiptNumber: string;
  normalizedKey: string;
} {
  const prefix = buildAutoReceiptPrefix(churchCode, donationDate);
  const validation = validateNumericReceiptSuffix(rawDigits);
  if (!validation.valid) {
    return {
      valid: false,
      error: validation.error,
      prefix,
      numericValue: '',
      fullReceiptNumber: '',
      normalizedKey: '',
    };
  }
  const fullReceiptNumber = `${prefix}${validation.numericValue}`;
  return {
    valid: true,
    prefix,
    numericValue: validation.numericValue,
    fullReceiptNumber,
    normalizedKey: fullReceiptNumber.toLowerCase(),
  };
}

/**
 * Extracts trailing positive integer digits (without leading zeros) from an existing receipt number.
 */
export function extractReceiptSuffixDigits(fullReceipt: string | null | undefined): string {
  if (!fullReceipt || typeof fullReceipt !== 'string') return '';
  const trimmed = fullReceipt.trim();
  if (!trimmed) return '';
  if (trimmed.includes('/')) {
    const tail = trimmed.slice(trimmed.lastIndexOf('/') + 1);
    const tailDigits = tail.replace(/\D/g, '').replace(/^0+/, '');
    if (tailDigits) return tailDigits;
  }
  const trailingMatch = /(\d+)$/.exec(trimmed);
  if (!trailingMatch) return '';
  return trailingMatch[1].replace(/^0+/, '');
}

/**
 * Formats a canonical stored receipt number (e.g., "GBC-CHN/2026-27/142")
 * for clean UI and report display by stripping the church/FY prefix ("142").
 * Falls back to trimmed text if no trailing numeric segment exists.
 */
export function formatReceiptDisplay(rawReceipt: string | null | undefined): string {
  if (!rawReceipt || typeof rawReceipt !== 'string') return '';
  const trimmed = rawReceipt.trim();
  if (!trimmed) return '';
  const suffixDigits = extractReceiptSuffixDigits(trimmed);
  if (suffixDigits) return suffixDigits;
  if (trimmed.includes('/')) {
    const tail = trimmed.slice(trimmed.lastIndexOf('/') + 1).trim();
    if (tail) return tail;
  }
  return trimmed;
}

/**
 * Matches a search query against either the canonical stored receipt number
 * (e.g., "GBC-CHN/2026-27/142") or its short displayed number ("142").
 */
export function matchesReceiptSearch(
  rawReceipt: string | null | undefined,
  rawQuery: string | null | undefined
): boolean {
  const query = (rawQuery || '').trim().toLowerCase();
  if (!query) return true;
  if (!rawReceipt || typeof rawReceipt !== 'string') return false;
  const canonical = rawReceipt.trim().toLowerCase();
  const display = formatReceiptDisplay(rawReceipt).toLowerCase();
  return canonical.includes(query) || display.includes(query);
}

/**
 * Validates a full receipt number string.
 */
export function validateReceiptNumber(raw: string | undefined | null): {
  valid: boolean;
  error?: string;
  normalized: string;
} {
  if (!raw || typeof raw !== 'string') {
    return { valid: false, error: 'Receipt number is required.', normalized: '' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: 'Receipt number cannot be blank.', normalized: '' };
  }
  if (trimmed.length > 50) {
    return { valid: false, error: 'Receipt number cannot exceed 50 characters.', normalized: '' };
  }
  return { valid: true, normalized: trimmed.toLowerCase() };
}

/**
 * Calculates Indian Financial Year (1 April through 31 March) from a date.
 * Asia/Kolkata timezone friendly.
 */
export function getFinancialYear(dateInput: string | Date): FinancialYearInfo {
  let year: number;
  let month: number; // 1-12 (1 = Jan, 4 = April)

  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
    if (match) {
      year = parseInt(match[1], 10);
      month = parseInt(match[2], 10);
    } else {
      const parsed = new Date(trimmed);
      const istDate = parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const istParts = istDate.split('-');
      year = parseInt(istParts[0], 10);
      month = parseInt(istParts[1], 10);
    }
  } else {
    const istDate = dateInput.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const istParts = istDate.split('-');
    year = parseInt(istParts[0], 10);
    month = parseInt(istParts[1], 10);
  }

  let startYear: number;
  let endYear: number;

  if (month >= 4) {
    // April 1 through Dec 31
    startYear = year;
    endYear = year + 1;
  } else {
    // Jan 1 through March 31
    startYear = year - 1;
    endYear = year;
  }

  const endShort = String(endYear).slice(-2);
  const fyCode = `${startYear}-${endShort}`;
  const label = `FY ${startYear}–${endShort}`;
  const startDate = `${startYear}-04-01`;
  const endDate = `${endYear}-03-31`;

  return {
    fyCode,
    label,
    startDate,
    endDate,
    startYear,
    endYear,
  };
}

/**
 * Computes list of recent financial years for selection dropdowns.
 */
export function getFinancialYearOptions(count = 5): FinancialYearInfo[] {
  const current = getFinancialYear(new Date());
  const list: FinancialYearInfo[] = [];
  for (let i = 0; i < count; i++) {
    const startYear = current.startYear - i;
    const endYear = startYear + 1;
    const endShort = String(endYear).slice(-2);
    list.push({
      fyCode: `${startYear}-${endShort}`,
      label: `FY ${startYear}–${endShort}`,
      startDate: `${startYear}-04-01`,
      endDate: `${endYear}-03-31`,
      startYear,
      endYear,
    });
  }
  return list;
}

export interface DonorRankingInput {
  memberId: string;
  memberName: string;
  totalAmount: number;
  isActive: boolean;
  memberNumber?: string;
}

export interface DonorRankedOutput extends DonorRankingInput {
  rank: number;
}

/**
 * Standard competition ranking (1, 2, 2, 4).
 * Active church members only are included in leaderboard rankings.
 * Ranking ties depend on total amount only.
 * Secondary stable ordering by memberName then memberId for consistent display.
 */
export function calculateRankings(donors: DonorRankingInput[]): DonorRankedOutput[] {
  // Include active members only, then sort primarily by totalAmount descending,
  // secondarily by memberName ascending, then memberId
  const sorted = donors
    .filter((d) => d.isActive)
    .sort((a, b) => {
      if (b.totalAmount !== a.totalAmount) {
        return b.totalAmount - a.totalAmount;
      }
      const nameDiff = a.memberName.localeCompare(b.memberName);
      if (nameDiff !== 0) return nameDiff;
      return a.memberId.localeCompare(b.memberId);
    });

  const ranked: DonorRankedOutput[] = [];
  let currentRank = 1;

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (i > 0) {
      const prev = sorted[i - 1];
      if (item.totalAmount === prev.totalAmount) {
        // Equal rank
        ranked.push({ ...item, rank: ranked[i - 1].rank });
      } else {
        // Competition rank: current rank is 1 + index
        currentRank = i + 1;
        ranked.push({ ...item, rank: currentRank });
      }
    } else {
      ranked.push({ ...item, rank: 1 });
    }
  }

  return ranked;
}

/**
 * Validates whether a user can change membership status (active <-> inactive).
 * Allowed for Platform Admins and Church Accountants with a required audit reason.
 */
export function validateMemberStatusChange(
  actor: { isPlatformAdmin: boolean; churchRoles: string[] },
  currentStatus: MembershipStatus,
  newStatus: MembershipStatus,
  reason?: string
): { allowed: boolean; error?: string } {
  const hasPermission =
    actor.isPlatformAdmin ||
    actor.churchRoles.includes('accountant');
  if (!hasPermission) {
    return {
      allowed: false,
      error: 'Only Platform Admins and Accountants can change membership status.',
    };
  }

  if (currentStatus === newStatus) {
    return {
      allowed: false,
      error: `Member is already ${currentStatus}.`,
    };
  }

  if (!reason || reason.trim().length < 3) {
    return {
      allowed: false,
      error: 'A clear reason of at least 3 characters is strictly required to change membership status.',
    };
  }

  return { allowed: true };
}

/**
 * Checks role-based action permissions according to specification.
 */
export type PermittedAction =
  | 'create_church'
  | 'manage_staff_roles'
  | 'assign_collector_role' // Platform Admin or Accountant (from church members)
  | 'create_member'
  | 'edit_member_basic' // Collector can edit name, contact phone
  | 'change_member_status' // Platform Admin or Accountant
  | 'edit_village_name' // Platform Admin, Accountant, and Collector
  | 'edit_gender' // Platform Admin, Accountant, Collector, or Member (own profile)
  | 'create_donation' // Platform Admin, Accountant, Collector
  | 'edit_donation' // Platform Admin or Accountant only
  | 'cancel_donation' // Platform Admin or Accountant only
  | 'correct_receipt_number' // Platform Admin or Accountant only
  | 'approve_access_request' // Platform Admin or Accountant
  | 'generate_bulk_reports' // Platform Admin, Accountant, or Analytics (read-only export)
  | 'view_all_church_donations' // Platform Admin, Accountant, Analytics, Collector
  | 'view_own_donations_only' // Member
  | 'manage_member_share_links' // Platform Admin, Accountant, Collector
  | 'configure_church_settings'; // Platform Admin only

export function checkRolePermission(
  role: UserRole | 'none',
  action: PermittedAction
): { allowed: boolean; reason?: string } {
  if (role === 'none') {
    return { allowed: false, reason: 'No access permissions granted for this church.' };
  }

  switch (action) {
    case 'create_church':
    case 'manage_staff_roles':
      return role === 'platform_admin'
        ? { allowed: true }
        : { allowed: false, reason: 'Requires Platform Admin privileges.' };

    case 'configure_church_settings':
      return role === 'platform_admin'
        ? { allowed: true }
        : {
            allowed: false,
            reason:
              'Only Platform Admins can access Church Administration Settings.',
          };

    case 'assign_collector_role':
      return role === 'platform_admin' || role === 'accountant'
        ? { allowed: true }
        : { allowed: false, reason: 'Only Platform Admins and Accountants can assign staff roles.' };

    case 'create_member':
      return role === 'platform_admin' || role === 'accountant'
        ? { allowed: true }
        : { allowed: false, reason: 'Analytics, Collectors, and Members cannot register new members.' };

    case 'edit_member_basic':
      return role === 'platform_admin' || role === 'accountant' || role === 'collector'
        ? { allowed: true }
        : { allowed: false, reason: 'Insufficient privileges to edit member records.' };

    case 'change_member_status':
      return role === 'platform_admin' || role === 'accountant'
        ? { allowed: true }
        : { allowed: false, reason: 'Strictly restricted to Platform Admins and Accountants.' };

    case 'edit_village_name':
      return role === 'platform_admin' || role === 'accountant' || role === 'collector'
        ? { allowed: true }
        : { allowed: false, reason: 'Insufficient privileges to modify Village Name.' };

    case 'edit_gender':
      return role === 'platform_admin' || role === 'accountant' || role === 'collector' || role === 'member'
        ? { allowed: true }
        : { allowed: false, reason: 'Insufficient privileges to update member Gender.' };

    case 'create_donation':
      return role === 'platform_admin' || role === 'accountant' || role === 'collector'
        ? { allowed: true }
        : { allowed: false, reason: 'Analytics users and Members cannot record donations.' };

    case 'edit_donation':
    case 'cancel_donation':
    case 'correct_receipt_number':
      return role === 'platform_admin' || role === 'accountant'
        ? { allowed: true }
        : { allowed: false, reason: 'Only Platform Admins and Accountants can edit or cancel donations.' };

    case 'approve_access_request':
      return role === 'platform_admin' || role === 'accountant'
        ? { allowed: true }
        : { allowed: false, reason: 'Only Platform Admins and church Accountants can verify and approve member access.' };

    case 'generate_bulk_reports':
      return role === 'platform_admin' || role === 'accountant' || role === 'analytics'
        ? { allowed: true }
        : { allowed: false, reason: 'Collectors and Members cannot generate bulk financial or member exports.' };

    case 'view_all_church_donations':
      return role === 'platform_admin' || role === 'accountant' || role === 'analytics' || role === 'collector'
        ? { allowed: true }
        : { allowed: false, reason: 'Members can only view their own donations.' };

    case 'view_own_donations_only':
      return { allowed: true };

    case 'manage_member_share_links':
      return role === 'platform_admin' || role === 'accountant' || role === 'collector'
        ? { allowed: true }
        : { allowed: false, reason: 'Analytics users and Members cannot generate or revoke member links.' };

    default:
      return { allowed: false, reason: 'Action not permitted.' };
  }
}

const ROLE_PRECEDENCE: Record<string, number> = {
  platform_admin: 0,
  accountant: 1,
  analytics: 2,
  collector: 3,
  member: 4,
};

/**
 * Resolves the highest-privilege role when a user has multiple approved roles
 * in the same church (for example, 'member' + assigned 'analytics' or 'collector').
 */
export function getHighestChurchRole(
  roles: Array<UserRole | string | null | undefined>
): UserRole | 'none' {
  let best: UserRole | 'none' = 'none';
  let bestRank = Number.MAX_SAFE_INTEGER;

  for (const r of roles) {
    if (!r || !(r in ROLE_PRECEDENCE)) continue;
    const rank = ROLE_PRECEDENCE[r];
    if (rank < bestRank) {
      bestRank = rank;
      best = r as UserRole;
    }
  }
  return best;
}

/**
 * Returns which staff roles the actor is permitted to assign within a church.
 * Accountants can assign 'collector' and 'analytics' (from active linked church members).
 * Platform Admins can assign 'collector', 'analytics', and 'accountant'.
 */
export function getAssignableStaffRoles(
  actorRole: UserRole | 'none',
  isPlatformAdmin = false
): Array<'collector' | 'analytics' | 'accountant'> {
  if (isPlatformAdmin || actorRole === 'platform_admin') {
    return ['collector', 'analytics', 'accountant'];
  }
  if (actorRole === 'accountant') {
    return ['collector', 'analytics'];
  }
  return [];
}

/**
 * Checks whether the actor may suspend or restore a specific staff assignment role.
 */
export function canManageStaffAssignmentStatus(
  actorRole: UserRole | 'none',
  targetRole: string,
  isPlatformAdmin = false
): boolean {
  if (isPlatformAdmin || actorRole === 'platform_admin') {
    return targetRole === 'accountant' || targetRole === 'analytics' || targetRole === 'collector';
  }
  if (actorRole === 'accountant') {
    return targetRole === 'collector' || targetRole === 'analytics';
  }
  return false;
}

/**
 * Only Platform Admins can interactively switch between active churches.
 * All other roles stay scoped to their assigned church or dedicated /<slug> link.
 */
export function canSwitchActiveChurch(
  actorRole: UserRole | 'none',
  isPlatformAdmin = false
): boolean {
  return isPlatformAdmin || actorRole === 'platform_admin';
}

/**
 * Validates Gender values.
 * NULL means not provided and is distinct from 'prefer_not_to_say'.
 */
export function validateGender(
  val: string | null | undefined
): Gender | null {
  if (val === null || val === undefined || val === '') {
    return null;
  }
  const normalized = val.trim().toLowerCase();
  if (normalized === 'male' || normalized === 'female' || normalized === 'other' || normalized === 'prefer_not_to_say') {
    return normalized as Gender;
  }
  return null;
}

export const GENDER_LABELS: Record<Gender, string> = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
  prefer_not_to_say: 'Prefer not to say',
};

/**
 * Standard SMS confirmation message formatting.
 * “Thank you, {member_name}. {church_name} has recorded your donation of INR {amount} towards {category} on {donation_date}. Receipt: {receipt_number}.”
 */
export function formatSmsMessage(vars: {
  memberName: string;
  churchName: string;
  amount: number | string;
  category: string;
  donationDate: string;
  receiptNumber: string;
}): string {
  const formattedAmount = Number(vars.amount).toFixed(2);
  return `Thank you, ${vars.memberName}. ${vars.churchName} has recorded your donation of INR ${formattedAmount} towards ${vars.category} on ${vars.donationDate}. Receipt: ${vars.receiptNumber}.`;
}

/**
 * Sanitizes cell contents for Excel export to prevent CSV / formula injection.
 * Escapes leading =, +, -, @, \t, \r with a leading single quote.
 */
export function sanitizeExcelCell(val: unknown): unknown {
  if (typeof val !== 'string') {
    return val;
  }
  const dangerousChars = ['=', '+', '-', '@', '\t', '\r'];
  if (val.length > 0 && dangerousChars.includes(val[0])) {
    return `'${val}`;
  }
  return val;
}

/**
 * Formats Indian Currency (INR) with 2 decimals.
 */
export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Validates Date of Birth according to strict domain rules:
 * - Must be a valid calendar date format (YYYY-MM-DD)
 * - Must not be in the future
 * - Must not be more than 150 years in the past
 */
export function validateDateOfBirth(dob: string | null | undefined): {
  valid: boolean;
  error?: string;
} {
  if (!dob || typeof dob !== 'string' || !dob.trim()) {
    return { valid: false, error: 'Date of birth is required.' };
  }
  const trimmed = dob.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { valid: false, error: 'Date of birth must be in YYYY-MM-DD format.' };
  }
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);

  const parsed = new Date(year, month, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== day
  ) {
    return { valid: false, error: 'Invalid calendar date.' };
  }

  const today = new Date();
  today.setHours(23, 59, 59, 999);
  if (parsed > today) {
    return { valid: false, error: 'Date of birth cannot be in the future.' };
  }

  const minDate = new Date();
  minDate.setFullYear(minDate.getFullYear() - 150);
  if (parsed < minDate) {
    return { valid: false, error: 'Please enter a realistic date of birth.' };
  }

  return { valid: true };
}

/**
 * Strips non-digit characters and removes an optional leading +91 / 91 / 0 prefix
 * so Indian mobile inputs store only the 10-digit mobile number.
 */
export function formatIndianMobileInput(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (digits.length > 10 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  return digits.slice(0, 10);
}

/**
 * Validates and normalizes Indian 10-digit mobile numbers without +91 prefix.
 * Accepts 10 digits starting with 6, 7, 8, or 9 (auto-stripping pasted +91 / 0 prefixes),
 * and rejects invalid lengths, non-Indian prefixes, or all-identical repeating digits.
 */
export function normalizePhoneNumber(phone: string | null | undefined): {
  normalized: string;
  valid: boolean;
  error?: string;
} {
  if (!phone || typeof phone !== 'string' || !phone.trim()) {
    return { normalized: '', valid: false, error: 'Mobile number is required.' };
  }
  const trimmed = phone.trim();
  // Allow digits, spaces, hyphens, parentheses, and an optional leading +
  if (!/^[+\d\s\-()]+$/.test(trimmed)) {
    return {
      normalized: trimmed,
      valid: false,
      error: 'Mobile number can only contain digits.',
    };
  }

  let cleaned = trimmed.replace(/[\s\-()]/g, '');
  if (cleaned.startsWith('+91') && cleaned.length === 13) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = cleaned.slice(1);
  }

  if (!/^[6-9][0-9]{9}$/.test(cleaned)) {
    return {
      normalized: trimmed,
      valid: false,
      error: 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).',
    };
  }

  if (/^(\d)\1{9}$/.test(cleaned)) {
    return {
      normalized: trimmed,
      valid: false,
      error: 'Please enter a valid Indian mobile number (repeating digits are not allowed).',
    };
  }

  return { normalized: cleaned, valid: true };
}

export interface OnboardingProfileInput {
  fullName: string;
  dateOfBirth: string;
  phone: string;
  gender: Gender | '';
  villageName: string;
  churchId: string;
  isDraft?: boolean;
}

/**
 * Validates onboarding profile submissions.
 * When isDraft is true, incomplete fields are allowed.
 * When isDraft is false, all fields are strictly required.
 */
export function validateOnboardingProfile(
  input: OnboardingProfileInput
): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  if (!input.churchId || !input.churchId.trim()) {
    errors.churchId = 'Please select a church.';
  }

  // Drafts only require church selection
  if (input.isDraft) {
    return { valid: Object.keys(errors).length === 0, errors };
  }

  // Full validation for final submission
  if (!input.fullName || input.fullName.trim().length === 0) {
    errors.fullName = 'Full name is required.';
  }

  const dobValidation = validateDateOfBirth(input.dateOfBirth);
  if (!dobValidation.valid) {
    errors.dateOfBirth = dobValidation.error || 'Invalid date of birth.';
  }

  const phoneValidation = normalizePhoneNumber(input.phone);
  if (!phoneValidation.valid) {
    errors.phone = phoneValidation.error || 'Invalid phone number.';
  }

  const genderVal = validateGender(input.gender);
  if (!genderVal) {
    errors.gender = 'Please select a gender option.';
  }

  if (!input.villageName || input.villageName.trim().length === 0) {
    errors.villageName = 'Village / City Name is required.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export type MergeChoice = 'existing' | 'applicant' | 'custom';

export interface FieldMergeOption<T> {
  existingValue: T | null;
  applicantValue: T | null;
  choice: MergeChoice;
  customValue?: T | null;
}

/**
 * Resolves a single field value based on Accountant selection.
 * Returns null if no explicit choice has been selected yet.
 */
export function resolveReviewedField<T>(
  existingValue: T | null | undefined,
  applicantValue: T | null | undefined,
  choice: MergeChoice | null | undefined,
  customValue?: T | null
): T | null {
  if (!choice) {
    return null;
  }
  if (choice === 'custom' && customValue !== undefined && customValue !== null && customValue !== '') {
    return customValue;
  }
  if (choice === 'applicant' && applicantValue !== undefined && applicantValue !== null && applicantValue !== '') {
    return applicantValue;
  }
  return existingValue ?? null;
}

/**
 * Validates that an explicit reconciliation choice was picked (and custom value is non-empty when 'custom').
 */
export function isReviewFieldChoiceValid(
  choice: MergeChoice | null | undefined,
  customValue?: string | null
): boolean {
  if (!choice) return false;
  if (choice === 'custom') {
    return Boolean((customValue || '').trim());
  }
  return true;
}

export interface MemberMappingSearchCandidate {
  id: string;
  full_name: string;
  member_number?: string | null;
  village_name?: string | null;
  contact_phone?: string | null;
  membership_status?: MembershipStatus | string | null;
}

/**
 * Filters church members across Full Name, Member ID, Village / City, and Phone Number.
 * When search query is empty, prioritizes closest matches to the applicant's name or phone first.
 */
export function filterMembersForMapping<T extends MemberMappingSearchCandidate>(
  members: T[],
  query: string,
  applicantContext?: {
    applicantName?: string | null;
    applicantPhone?: string | null;
  }
): {
  matches: T[];
  suggestedIds: string[];
} {
  const normalizedQuery = (query || '').trim().toLowerCase();
  const queryDigits = normalizedQuery.replace(/\D/g, '');

  const appNameLower = (applicantContext?.applicantName || '').trim().toLowerCase();
  const appPhoneDigits = (applicantContext?.applicantPhone || '').replace(/\D/g, '');
  const appPhoneTail = appPhoneDigits.length >= 6 ? appPhoneDigits.slice(-8) : '';

  const isSuggestedMatch = (m: T): boolean => {
    const nameLower = (m.full_name || '').trim().toLowerCase();
    const phoneDigits = (m.contact_phone || '').replace(/\D/g, '');
    const nameMatch =
      Boolean(appNameLower) &&
      (nameLower === appNameLower ||
        nameLower.includes(appNameLower) ||
        appNameLower.includes(nameLower));
    const phoneMatch =
      Boolean(appPhoneTail) && Boolean(phoneDigits) && phoneDigits.endsWith(appPhoneTail);
    return nameMatch || phoneMatch;
  };

  const suggestedIds = members.filter(isSuggestedMatch).map((m) => m.id);
  const suggestedSet = new Set(suggestedIds);

  if (!normalizedQuery) {
    const sorted = [...members].sort((a, b) => {
      const aSug = suggestedSet.has(a.id) ? 0 : 1;
      const bSug = suggestedSet.has(b.id) ? 0 : 1;
      if (aSug !== bSug) return aSug - bSug;
      return (a.full_name || '').localeCompare(b.full_name || '');
    });
    return { matches: sorted, suggestedIds };
  }

  const matched = members.filter((m) => {
    const fullName = (m.full_name || '').toLowerCase();
    const memberNumber = (m.member_number || '').toLowerCase();
    const village = (m.village_name || '').toLowerCase();
    const phoneRaw = (m.contact_phone || '').toLowerCase();
    const phoneDigits = phoneRaw.replace(/\D/g, '');

    return (
      fullName.includes(normalizedQuery) ||
      memberNumber.includes(normalizedQuery) ||
      village.includes(normalizedQuery) ||
      phoneRaw.includes(normalizedQuery) ||
      (queryDigits.length >= 3 && phoneDigits.includes(queryDigits))
    );
  });

  return { matches: matched, suggestedIds };
}

export interface MemberSelfProfileInput {
  fullName: string;
  contactPhone: string;
  gender: Gender | '' | null | undefined;
}

/**
 * Validates member profile self-updates.
 * Members cannot alter their login or contact email from self-profile update.
 * Mandatory fields:
 * - fullName
 * - contactPhone (10-digit Indian mobile number)
 * - gender
 */
export function validateMemberSelfProfileUpdate(input: MemberSelfProfileInput): {
  valid: boolean;
  errors: Record<string, string>;
  normalized: {
    fullName: string;
    contactPhone: string;
    gender: Gender | null;
  };
} {
  const errors: Record<string, string> = {};

  const trimmedName = (input.fullName || '').trim();
  if (trimmedName.length === 0) {
    errors.fullName = 'Full name is required.';
  }

  const phoneValidation = normalizePhoneNumber(input.contactPhone);
  if (!phoneValidation.valid) {
    errors.contactPhone =
      phoneValidation.error || 'Valid 10-digit Indian mobile number is required.';
  }

  const validatedGender = validateGender(input.gender);
  if (!validatedGender) {
    errors.gender = 'Please select a gender option.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      fullName: trimmedName,
      contactPhone: phoneValidation.valid
        ? phoneValidation.normalized
        : (input.contactPhone || '').trim(),
      gender: validatedGender,
    },
  };
}

export interface NewChurchMemberInput {
  fullName: string;
  villageName: string;
  gender: Gender | '' | null | undefined;
  contactPhone?: string | null;
  dateOfBirth?: string | null;
}

/**
 * Validates creating a new church member.
 * Mandatory fields:
 * - fullName
 * - villageName
 * - gender
 */
export function validateNewChurchMember(input: NewChurchMemberInput): {
  valid: boolean;
  errors: Record<string, string>;
  normalized: {
    fullName: string;
    villageName: string;
    gender: Gender | null;
    contactPhone: string | null;
    dateOfBirth: string | null;
  };
} {
  const errors: Record<string, string> = {};

  const trimmedName = (input.fullName || '').trim();
  if (trimmedName.length === 0) {
    errors.fullName = 'Full Name is required.';
  }

  const trimmedVillage = (input.villageName || '').trim();
  if (trimmedVillage.length === 0) {
    errors.villageName = 'Village / City Name is required.';
  }

  const validatedGender = validateGender(input.gender);
  if (!validatedGender) {
    errors.gender = 'Gender is required.';
  }

  const trimmedPhone = (input.contactPhone || '').trim();
  let normalizedPhone: string | null = trimmedPhone.length > 0 ? trimmedPhone : null;
  if (trimmedPhone.length > 0) {
    const phoneRes = normalizePhoneNumber(trimmedPhone);
    if (!phoneRes.valid) {
      errors.contactPhone = phoneRes.error || 'Please enter a valid phone number.';
    } else {
      normalizedPhone = phoneRes.normalized;
    }
  }

  const trimmedDob = (input.dateOfBirth || '').trim();
  if (trimmedDob.length > 0) {
    const dobRes = validateDateOfBirth(trimmedDob);
    if (!dobRes.valid) {
      errors.dateOfBirth = dobRes.error || 'Please enter a valid date of birth.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      fullName: trimmedName,
      villageName: trimmedVillage,
      gender: validatedGender,
      contactPhone: normalizedPhone,
      dateOfBirth: trimmedDob.length > 0 ? trimmedDob : null,
    },
  };
}

/**
 * Builds a deduplicated, alphabetically sorted list of unique Village / City names
 * from raw database records (case-insensitive deduplication preserving first clean casing).
 */
export function buildVillageSuggestions(rawValues: Array<string | null | undefined>): string[] {
  const seen = new Map<string, string>();
  for (const raw of rawValues) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
}

/**
 * Filters database village suggestions against user input and determines
 * whether the typed value can be added as a brand-new entry.
 */
export function filterVillageSuggestions(
  suggestions: string[],
  query: string
): {
  matches: string[];
  canAddNew: boolean;
  trimmedQuery: string;
} {
  const trimmedQuery = (query || '').trim().replace(/\s+/g, ' ');
  if (!trimmedQuery) {
    return {
      matches: suggestions,
      canAddNew: false,
      trimmedQuery: '',
    };
  }

  const lower = trimmedQuery.toLowerCase();
  const prefixMatches: string[] = [];
  const substringMatches: string[] = [];
  let hasExactMatch = false;

  for (const item of suggestions) {
    const itemLower = item.toLowerCase();
    if (itemLower === lower) {
      hasExactMatch = true;
    }
    if (itemLower.startsWith(lower)) {
      prefixMatches.push(item);
    } else if (itemLower.includes(lower)) {
      substringMatches.push(item);
    }
  }

  return {
    matches: [...prefixMatches, ...substringMatches],
    canAddNew: !hasExactMatch,
    trimmedQuery,
  };
}

/**
 * Builds the unauthenticated single-use member portal URL (scoped to the church subdomain when provided).
 */
export function buildMemberPortalUrl(
  originOrHref: string,
  rawToken: string,
  churchSlug?: string | null,
  configuredRootDomain?: string | null
): string {
  const cleanToken = (rawToken || '').trim();
  const cleanSlug = churchSlug ? suggestChurchSlug(churchSlug) : '';
  const baseOrigin =
    cleanSlug && validateChurchSlug(cleanSlug).valid
      ? buildChurchSubdomainUrl(originOrHref, cleanSlug, configuredRootDomain)
      : (originOrHref || '').replace(/\/+$/, '');
  return `${baseOrigin}/member-portal?token=${encodeURIComponent(cleanToken)}`;
}

/**
 * Builds a WhatsApp click-to-chat URL with a polite single-use link message.
 */
export function buildMemberShareWhatsAppUrl(params: {
  phone?: string | null;
  memberName: string;
  churchName: string;
  portalUrl: string;
}): string {
  const digits = (params.phone || '').replace(/\D/g, '');
  let waPhone = '';
  if (/^[6-9]\d{9}$/.test(digits)) {
    waPhone = `91${digits}`;
  } else if (/^91[6-9]\d{9}$/.test(digits)) {
    waPhone = digits;
  }

  const text = `Hello ${params.memberName}, here is your personal single-use view-only link for ${params.churchName}. Please note this link expires automatically after you open it once:\n${params.portalUrl}`;
  const encodedText = encodeURIComponent(text);
  return waPhone
    ? `https://wa.me/${waPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

const RESERVED_CHURCH_SLUGS = new Set([
  'www',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'cdn',
  'static',
  'ns1',
  'ns2',
  'app',
  'admin',
  'dashboard',
  'portal',
  'home',
  'privacy',
  'privacy-policy',
  'terms',
  'terms-of-service',
  'member-portal',
  'api',
  'auth',
  'login',
  'c',
  'assets',
  'favicon-ico',
  'robots-txt',
  'church-management-system',
]);

const TWO_PART_PUBLIC_SUFFIXES = new Set([
  'co.in',
  'org.in',
  'net.in',
  'ac.in',
  'edu.in',
  'gov.in',
  'co.uk',
  'org.uk',
  'ac.uk',
  'com.au',
  'org.au',
  'net.au',
  'co.nz',
  'org.nz',
  'co.za',
  'com.br',
  'com.sg',
]);

const PLATFORM_THREE_LABEL_SUFFIXES = new Set([
  'pages.dev',
  'workers.dev',
  'vercel.app',
  'netlify.app',
  'fly.dev',
  'onrender.com',
]);

/**
 * Normalizes user input while typing into a custom church subdomain field
 * (lowercase, replaces spaces/symbols with hyphens, preserves a trailing hyphen while typing, max 63 DNS label chars).
 */
export function normalizeChurchSlugInput(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, 63);
}

/**
 * Generates a clean finalized DNS-safe subdomain label from a church name or code.
 */
export function suggestChurchSlug(codeOrName: string): string {
  const cleaned = normalizeChurchSlugInput(codeOrName).replace(/-+$/, '');
  return cleaned.slice(0, 63);
}

/**
 * Validates and finalizes a custom church subdomain label before saving.
 */
export function validateChurchSlug(slug: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeChurchSlugInput(slug).replace(/-+$/, '');

  if (!normalized) {
    return { valid: false, normalized, error: 'Church subdomain name is required.' };
  }
  if (normalized.length < 2) {
    return {
      valid: false,
      normalized,
      error: 'Subdomain name must be at least 2 characters long.',
    };
  }
  if (normalized.length > 63) {
    return {
      valid: false,
      normalized,
      error: 'Subdomain name cannot exceed 63 characters.',
    };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Use lowercase letters, numbers, and single hyphens only.',
    };
  }
  if (RESERVED_CHURCH_SLUGS.has(normalized)) {
    return {
      valid: false,
      normalized,
      error: `"${normalized}" is a reserved subdomain name. Please choose another.`,
    };
  }

  return { valid: true, normalized };
}

function isIpLiteralHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.includes(':')) return true;
  return false;
}

function parseUrlHostParts(urlOrHost: string): {
  protocol: string;
  hostname: string;
  port: string;
} {
  const trimmed = (urlOrHost || '').trim();
  if (!trimmed) {
    return { protocol: 'https:', hostname: '', port: '' };
  }
  try {
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
    const parsed = new URL(hasScheme ? trimmed : `https://${trimmed.replace(/^\/+/, '')}`);
    return {
      protocol: parsed.protocol || 'https:',
      hostname: (parsed.hostname || '').toLowerCase(),
      port: parsed.port || '',
    };
  } catch {
    const cleanHost = trimmed
      .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
      .split('/')[0]
      .split(':')[0]
      .toLowerCase();
    return { protocol: 'https:', hostname: cleanHost, port: '' };
  }
}

/**
 * Normalizes an optional root domain configuration (e.g. "https://www.example.com/" -> "example.com").
 */
export function normalizeRootDomain(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const { hostname } = parseUrlHostParts(raw);
  return hostname.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
}

/**
 * Resolves the base root domain from a URL/hostname or configured VITE_APP_ROOT_DOMAIN.
 */
export function resolveRootDomainFromHost(
  urlOrHost: string,
  configuredRootDomain?: string | null
): string {
  const configRoot = normalizeRootDomain(configuredRootDomain);
  if (configRoot) return configRoot;

  const { hostname } = parseUrlHostParts(urlOrHost);
  if (!hostname) return '';
  if (isIpLiteralHostname(hostname)) return hostname;

  const cleanHost = hostname.replace(/^www\./, '').replace(/\.+$/, '');
  const parts = cleanHost.split('.').filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';

  if (parts[parts.length - 1] === 'localhost') {
    return 'localhost';
  }

  if (parts.length >= 2) {
    const tail2 = parts.slice(-2).join('.');
    if (tail2 === 'run.app') {
      return parts.length >= 4 ? parts.slice(-4).join('.') : cleanHost;
    }
    if (PLATFORM_THREE_LABEL_SUFFIXES.has(tail2) || TWO_PART_PUBLIC_SUFFIXES.has(tail2)) {
      return parts.length >= 3 ? parts.slice(-3).join('.') : cleanHost;
    }
  }

  return parts.slice(-2).join('.');
}

/**
 * Extracts a valid church subdomain label from a hostname/URL (e.g. "grace-bethel.example.com" -> "grace-bethel").
 * Returns null on root domains, www, IPs, and platform preview hosts without a church subdomain.
 */
export function extractChurchSubdomainFromHost(
  urlOrHost: string,
  configuredRootDomain?: string | null
): string | null {
  const { hostname } = parseUrlHostParts(urlOrHost);
  if (!hostname || isIpLiteralHostname(hostname)) return null;

  const rootDomain = resolveRootDomainFromHost(hostname, configuredRootDomain);
  if (!rootDomain || isIpLiteralHostname(rootDomain)) return null;

  const cleanHost = hostname.replace(/\.+$/, '');
  if (cleanHost === rootDomain || cleanHost === `www.${rootDomain}`) {
    return null;
  }

  const suffix = `.${rootDomain}`;
  if (!cleanHost.endsWith(suffix)) {
    return null;
  }

  const prefix = cleanHost.slice(0, -suffix.length);
  if (!prefix || prefix.includes('.') || prefix === 'www') {
    return null;
  }

  const validation = validateChurchSlug(prefix);
  return validation.valid ? validation.normalized : null;
}

/**
 * Builds the full subdomain portal URL for a church (e.g. "https://grace-bethel.example.com").
 */
export function buildChurchSubdomainUrl(
  originOrHref: string,
  slug: string,
  configuredRootDomain?: string | null
): string {
  const { protocol, hostname, port } = parseUrlHostParts(originOrHref);
  const cleanSlug = suggestChurchSlug(slug);
  const resolvedRoot = resolveRootDomainFromHost(hostname, configuredRootDomain);
  const fallbackConfig = normalizeRootDomain(configuredRootDomain);
  const rootDomain =
    resolvedRoot && !isIpLiteralHostname(resolvedRoot)
      ? resolvedRoot
      : fallbackConfig || 'example.com';
  const portSuffix = port ? `:${port}` : '';

  if (!cleanSlug) {
    return `${protocol}//${rootDomain}${portSuffix}`;
  }
  return `${protocol}//${cleanSlug}.${rootDomain}${portSuffix}`;
}

/**
 * Returns the subdomain host label without scheme (e.g. "grace-bethel.example.com").
 */
export function buildChurchHostLabel(
  originOrHref: string,
  slug: string,
  configuredRootDomain?: string | null
): string {
  const fullUrl = buildChurchSubdomainUrl(originOrHref, slug, configuredRootDomain);
  return parseUrlHostParts(fullUrl).hostname;
}

/**
 * Returns the dotted root domain suffix for UI input adornment (e.g. ".example.com").
 */
export function getRootDomainSuffix(
  originOrHref: string,
  configuredRootDomain?: string | null
): string {
  const resolvedRoot = resolveRootDomainFromHost(originOrHref, configuredRootDomain);
  const fallbackConfig = normalizeRootDomain(configuredRootDomain);
  const rootDomain =
    resolvedRoot && !isIpLiteralHostname(resolvedRoot)
      ? resolvedRoot
      : fallbackConfig || 'example.com';
  return `.${rootDomain}`;
}

/**
 * Builds the root multi-church application URL without any church subdomain (e.g. "https://example.com/").
 */
export function buildRootAppUrl(
  originOrHref: string,
  configuredRootDomain?: string | null
): string {
  const { protocol, hostname, port } = parseUrlHostParts(originOrHref);
  const resolvedRoot = resolveRootDomainFromHost(hostname, configuredRootDomain);
  const fallbackConfig = normalizeRootDomain(configuredRootDomain);
  const rootDomain = resolvedRoot || fallbackConfig || hostname || 'example.com';
  const portSuffix = port ? `:${port}` : '';
  const rootParts = rootDomain.split('.').filter(Boolean);
  const isThreeLabelWorkersAccountRoot =
    rootParts.length === 3 && rootParts[1] === 'workers' && rootParts[2] === 'dev';
  const targetHost = isThreeLabelWorkersAccountRoot
    ? `church-management-system.${rootDomain}`
    : rootDomain;
  return `${protocol}//${targetHost}${portSuffix}/`;
}

/**
 * Sanitizes live input for a church code:
 * - Auto-uppercases
 * - Strips all characters other than A-Z, 0-9, and hyphen (-)
 * - Collapses consecutive hyphens (--) and strips leading hyphens
 * - Preserves a single trailing hyphen while typing, capped at 20 characters
 */
export function normalizeChurchCodeInput(value: string): string {
  return (value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, 20);
}

/**
 * Validates and finalizes a church code:
 * - Uppercase letters (A-Z), digits (0-9), and single inner hyphens (-) only
 * - 2 to 20 characters long (cannot start or end with a hyphen)
 */
export function validateChurchCode(raw: string | null | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (raw || '').trim().toUpperCase();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Church code is required.' };
  }
  if (/[^A-Z0-9-]/.test(trimmed)) {
    return {
      valid: false,
      normalized: normalizeChurchCodeInput(trimmed).replace(/-+$/, ''),
      error: 'Church code may only contain letters, numbers, and hyphens (-).',
    };
  }
  const normalized = trimmed.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
  if (normalized.length < 2 || normalized.length > 20) {
    return {
      valid: false,
      normalized,
      error: 'Church code must be between 2 and 20 characters long.',
    };
  }
  if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(normalized) || normalized !== trimmed) {
    return {
      valid: false,
      normalized,
      error: 'Use letters, numbers, and single inner hyphens (-) only.',
    };
  }
  return { valid: true, normalized };
}

export interface NewChurchInput {
  name: string;
  code: string;
  slug: string;
  address: string;
  phone: string;
  email: string;
}

/**
 * Validates all mandatory fields when creating a new church.
 */
export function validateNewChurchInput(input: NewChurchInput): {
  valid: boolean;
  errors: Record<string, string>;
  normalized: {
    name: string;
    code: string;
    slug: string;
    address: string;
    phone: string;
    email: string;
  };
} {
  const errors: Record<string, string> = {};

  const name = (input.name || '').trim();
  if (!name) {
    errors.name = 'Church name is required.';
  }

  const codeCheck = validateChurchCode(input.code);
  if (!codeCheck.valid) {
    errors.code = codeCheck.error || 'Please enter a valid church code.';
  }

  const slugCheck = validateChurchSlug(input.slug);
  if (!slugCheck.valid) {
    errors.slug = slugCheck.error || 'Please enter a valid church URL slug.';
  }

  const address = (input.address || '').trim();
  if (!address) {
    errors.address = 'Church address is required.';
  }

  const phoneCheck = normalizePhoneNumber(input.phone);
  if (!phoneCheck.valid) {
    errors.phone = phoneCheck.error || 'Valid 10-digit Indian mobile number is required.';
  }

  const email = (input.email || '').trim().toLowerCase();
  if (!email) {
    errors.email = 'Church email address is required.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      name,
      code: codeCheck.normalized,
      slug: slugCheck.normalized,
      address,
      phone: phoneCheck.valid ? phoneCheck.normalized : (input.phone || '').trim(),
      email,
    },
  };
}

/**
 * Sanitizes a live member search string for PostgREST `.or()` / `.ilike` queries.
 * Removes PostgREST filter syntax delimiters and escapes SQL LIKE wildcards.
 */
export function sanitizeMemberSearchQuery(raw: string | null | undefined): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[(),\"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  return cleaned
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

/**
 * Builds a Supabase PostgREST `.or(...)` filter matching saved members by
 * full_name, member_number, or village_name. Returns null when query is blank.
 */
export function buildMemberSearchOrFilter(raw: string | null | undefined): string | null {
  const escaped = sanitizeMemberSearchQuery(raw);
  if (!escaped) return null;
  const pattern = `%${escaped}%`;
  return `full_name.ilike.${pattern},member_number.ilike.${pattern},village_name.ilike.${pattern}`;
}

export interface StaffCandidateOption {
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  member_id: string | null;
  member_number: string | null;
  village_name: string | null;
  membership_status: string | null;
  collector_status: 'approved' | 'suspended' | null;
  analytics_status?: 'approved' | 'suspended' | null;
}

/**
 * Builds a Supabase PostgREST `.or(...)` filter matching user profiles by
 * full_name, email, or phone. Returns null when query is blank.
 */
export function buildProfileSearchOrFilter(raw: string | null | undefined): string | null {
  const escaped = sanitizeMemberSearchQuery(raw);
  if (!escaped) return null;
  const pattern = `%${escaped}%`;
  return `full_name.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern}`;
}

/**
 * Filters staff candidates locally across full_name, email, phone (including digits-only
 * matching for formatted phone searches), and member_number. Used in preview mode and tests.
 */
export function filterStaffCandidates<T extends StaffCandidateOption>(
  candidates: T[],
  rawQuery: string | null | undefined,
  limit = 25
): T[] {
  const trimmed = (rawQuery || '').trim().toLowerCase();
  const cappedLimit = Math.min(Math.max(limit, 1), 50);

  if (!trimmed) {
    return candidates.slice(0, cappedLimit);
  }

  const digitsQuery = trimmed.replace(/\D/g, '');

  const matched = candidates.filter((c) => {
    const nameMatch = (c.full_name || '').toLowerCase().includes(trimmed);
    const emailMatch = (c.email || '').toLowerCase().includes(trimmed);
    const rawPhone = (c.phone || '').toLowerCase();
    const phoneDigits = rawPhone.replace(/\D/g, '');
    const phoneMatch =
      rawPhone.includes(trimmed) ||
      (digitsQuery.length >= 3 && phoneDigits.includes(digitsQuery));
    const memberNumberMatch = (c.member_number || '').toLowerCase().includes(trimmed);

    return nameMatch || emailMatch || phoneMatch || memberNumberMatch;
  });

  return matched.slice(0, cappedLimit);
}

export const DEFAULT_ANDROID_SMS_GATEWAY_URL = 'https://api.sms-gate.app/3rdparty/v1';

/**
 * Validates and normalizes the Android SMS Gateway Cloud/HTTPS base URL.
 * Blocks insecure http:, private LAN IPs, loopback, and link-local hosts.
 */
export function validateAndroidSmsGatewayUrl(rawUrl: string | null | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  const candidate = trimmed || DEFAULT_ANDROID_SMS_GATEWAY_URL;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      normalized: candidate,
      error: 'Enter a valid HTTPS URL (for example, https://api.sms-gate.app/3rdparty/v1).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: candidate,
      error: 'Gateway URL must start with https://',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: candidate,
      error: 'Gateway URL must not include embedded credentials.',
    };
  }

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
    return {
      valid: false,
      normalized: candidate,
      error: 'Private LAN, loopback, and link-local addresses are not allowed. Use Cloud Server (https://api.sms-gate.app/3rdparty/v1) or a public HTTPS endpoint.',
    };
  }

  return { valid: true, normalized: candidate };
}

/**
 * Normalizes Indian or international mobile numbers to E.164 format (+91XXXXXXXXXX)
 * for Android SMS Gateway delivery.
 */
export function formatPhoneForSmsGateway(rawPhone: string | null | undefined): string | null {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (hasPlus) {
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  if (/^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return `+${digits}`;
  }
  if (/^[1-9]\d{7,14}$/.test(digits)) {
    return `+${digits}`;
  }
  return null;
}

export interface AndroidSmsGatewayMessagePayload {
  id?: string;
  textMessage: {
    text: string;
  };
  phoneNumbers: string[];
  withDeliveryReport: boolean;
  deviceId?: string;
  simNumber?: 1 | 2;
}

/**
 * Builds the official capcom6/android-sms-gateway POST /messages JSON payload.
 */
export function buildAndroidSmsGatewayPayload(params: {
  phone: string;
  text: string;
  messageId?: string;
  deviceId?: string | null;
  simNumber?: number | null;
}): AndroidSmsGatewayMessagePayload {
  const payload: AndroidSmsGatewayMessagePayload = {
    textMessage: { text: params.text },
    phoneNumbers: [params.phone],
    withDeliveryReport: true,
  };

  if (params.messageId && params.messageId.trim()) {
    payload.id = params.messageId.trim();
  }
  if (params.deviceId && params.deviceId.trim()) {
    payload.deviceId = params.deviceId.trim();
  }
  if (params.simNumber === 1 || params.simNumber === 2) {
    payload.simNumber = params.simNumber;
  }

  return payload;
}

export interface DashboardDonationInput {
  donation_date: string;
  amount: number | string;
  deleted_at?: string | null;
  category?: { name?: string | null } | Array<{ name?: string | null }> | null;
  category_name?: string | null;
}

export interface CurrentMonthSummary {
  monthKey: string;
  monthLabel: string;
  totalAmount: number;
  receiptCount: number;
}

export interface MonthlyFyTrendPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  totalAmount: number;
  receiptCount: number;
  isCurrentMonth: boolean;
}

export interface CategoryBreakdownItem {
  categoryName: string;
  totalAmount: number;
  receiptCount: number;
  percentage: number;
}

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/**
 * Formats INR values compactly for chart axis ticks (e.g., ₹0, ₹850, ₹12.5k, ₹1.8L, ₹2.4Cr).
 */
export function formatCompactINR(amount: number): string {
  const value = Number(amount) || 0;
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10_000_000) {
    const cr = abs / 10_000_000;
    return `${sign}₹${Number(cr.toFixed(cr >= 10 ? 0 : 1))}Cr`;
  }
  if (abs >= 100_000) {
    const l = abs / 100_000;
    return `${sign}₹${Number(l.toFixed(l >= 10 ? 0 : 1))}L`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}₹${Number(k.toFixed(k >= 100 ? 0 : 1))}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

/**
 * Extracts YYYY-MM in Asia/Kolkata (or from a YYYY-MM-DD date string).
 */
export function getKolkataMonthKey(referenceDate: Date | string = new Date()): string {
  if (typeof referenceDate === 'string') {
    const m = /^(\d{4})-(\d{2})/.exec(referenceDate.trim());
    if (m) return `${m[1]}-${m[2]}`;
  }
  const parsed = typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate;
  const isoDate = parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return isoDate.slice(0, 7);
}

function formatMonthKeyLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const year = parseInt(m[1], 10);
  const monthIdx = parseInt(m[2], 10) - 1;
  const shortMonth = SHORT_MONTH_NAMES[monthIdx] || m[2];
  return `${shortMonth} ${year}`;
}

/**
 * Computes current Asia/Kolkata calendar month total and valid receipt count.
 */
export function computeCurrentMonthSummary(
  donations: DashboardDonationInput[],
  referenceDate: Date | string = new Date()
): CurrentMonthSummary {
  const monthKey = getKolkataMonthKey(referenceDate);
  let totalAmount = 0;
  let receiptCount = 0;

  for (const d of donations) {
    if (d.deleted_at) continue;
    const normDate = normalizeIsoDate(d.donation_date);
    if (!normDate || !normDate.startsWith(monthKey)) continue;
    totalAmount += Number(d.amount) || 0;
    receiptCount += 1;
  }

  return {
    monthKey,
    monthLabel: formatMonthKeyLabel(monthKey),
    totalAmount: Math.round(totalAmount * 100) / 100,
    receiptCount,
  };
}

/**
 * Builds the 12-month Indian Financial Year series (April through March) from active donations.
 */
export function buildMonthlyFyTrend(
  donations: DashboardDonationInput[],
  fyStartYear: number,
  referenceDate: Date | string = new Date()
): MonthlyFyTrendPoint[] {
  const currentMonthKey = getKolkataMonthKey(referenceDate);

  const buckets = new Map<string, { totalAmount: number; receiptCount: number }>();
  const orderedMonths: Array<{ monthKey: string; shortLabel: string; fullLabel: string }> = [];

  for (let i = 0; i < 12; i += 1) {
    const monthNumber = ((3 + i) % 12) + 1; // 4..12, then 1..3
    const year = monthNumber >= 4 ? fyStartYear : fyStartYear + 1;
    const monthKey = `${year}-${String(monthNumber).padStart(2, '0')}`;
    const shortLabel = SHORT_MONTH_NAMES[monthNumber - 1];
    orderedMonths.push({
      monthKey,
      shortLabel,
      fullLabel: `${shortLabel} ${year}`,
    });
    buckets.set(monthKey, { totalAmount: 0, receiptCount: 0 });
  }

  for (const d of donations) {
    if (d.deleted_at) continue;
    const normDate = normalizeIsoDate(d.donation_date);
    const monthKey = normDate.slice(0, 7);
    const bucket = buckets.get(monthKey);
    if (!bucket) continue;
    bucket.totalAmount += Number(d.amount) || 0;
    bucket.receiptCount += 1;
  }

  return orderedMonths.map((meta) => {
    const bucket = buckets.get(meta.monthKey)!;
    return {
      monthKey: meta.monthKey,
      shortLabel: meta.shortLabel,
      fullLabel: meta.fullLabel,
      totalAmount: Math.round(bucket.totalAmount * 100) / 100,
      receiptCount: bucket.receiptCount,
      isCurrentMonth: meta.monthKey === currentMonthKey,
    };
  });
}

/**
 * Aggregates non-deleted Financial Year donations by category, ranked descending by total amount.
 */
export function buildCategoryBreakdown(
  donations: DashboardDonationInput[]
): CategoryBreakdownItem[] {
  const map = new Map<string, { totalAmount: number; receiptCount: number }>();
  let grandTotal = 0;

  for (const d of donations) {
    if (d.deleted_at) continue;
    const joinedCategory = Array.isArray(d.category) ? d.category[0]?.name : d.category?.name;
    const rawName = joinedCategory || d.category_name || 'Uncategorized';
    const categoryName = rawName.trim() || 'Uncategorized';
    const amount = Number(d.amount) || 0;
    grandTotal += amount;

    const current = map.get(categoryName) || { totalAmount: 0, receiptCount: 0 };
    current.totalAmount += amount;
    current.receiptCount += 1;
    map.set(categoryName, current);
  }

  return Array.from(map.entries())
    .map(([categoryName, stats]) => {
      const roundedAmount = Math.round(stats.totalAmount * 100) / 100;
      const percentage =
        grandTotal > 0 ? Math.round((roundedAmount / grandTotal) * 1000) / 10 : 0;
      return {
        categoryName,
        totalAmount: roundedAmount,
        receiptCount: stats.receiptCount,
        percentage,
      };
    })
    .sort((a, b) => {
      if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
      return a.categoryName.localeCompare(b.categoryName);
    });
}

export const EXPENSE_PAYMENT_METHODS = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Cheque',
  'Other',
] as const;

export interface ExpenseValidationInput {
  amount: number | string;
  expenseDate: string;
  categoryId: string;
  paidFromAccountId: string;
  paymentMethod: string;
  payeeName: string;
  billReference?: string | null;
  notes?: string | null;
}

export interface ValidatedExpensePayload {
  amount: number;
  expenseDate: string;
  categoryId: string;
  paidFromAccountId: string;
  paymentMethod: (typeof EXPENSE_PAYMENT_METHODS)[number];
  payeeName: string;
  billReference: string | null;
  notes: string | null;
}

/**
 * Validates and normalizes an outgoing church expense entry prior to RPC submission.
 */
export function validateExpenseInput(input: ExpenseValidationInput): {
  valid: boolean;
  error?: string;
  sanitized?: ValidatedExpensePayload;
} {
  const numericAmount =
    typeof input.amount === 'number' ? input.amount : parseFloat(String(input.amount || '').trim());
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { valid: false, error: 'Expense amount must be greater than zero.' };
  }

  const trimmedDate = (input.expenseDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    return { valid: false, error: 'Please select a valid expense date.' };
  }

  const categoryId = (input.categoryId || '').trim();
  if (!categoryId) {
    return { valid: false, error: 'Please select an expense category.' };
  }

  const paidFromAccountId = (input.paidFromAccountId || '').trim();
  if (!paidFromAccountId) {
    return { valid: false, error: 'Please select a paid-from account.' };
  }

  const paymentMethod = (input.paymentMethod || '').trim() as (typeof EXPENSE_PAYMENT_METHODS)[number];
  if (!EXPENSE_PAYMENT_METHODS.includes(paymentMethod)) {
    return { valid: false, error: 'Please select a valid payment method.' };
  }

  const payeeName = (input.payeeName || '').trim();
  if (!payeeName) {
    return { valid: false, error: 'Payee / vendor name is required.' };
  }
  if (payeeName.length > 160) {
    return { valid: false, error: 'Payee / vendor name cannot exceed 160 characters.' };
  }

  const billReference = (input.billReference || '').trim() || null;
  const notes = (input.notes || '').trim() || null;

  return {
    valid: true,
    sanitized: {
      amount: Math.round(numericAmount * 100) / 100,
      expenseDate: trimmedDate,
      categoryId,
      paidFromAccountId,
      paymentMethod,
      payeeName,
      billReference,
      notes,
    },
  };
}

export interface DashboardExpenseInput {
  expense_date: string;
  amount: number | string;
  deleted_at?: string | null;
  category?: { name?: string | null } | Array<{ name?: string | null }> | null;
  category_name?: string | null;
  paid_from_account_id?: string | null;
}

export interface CurrentMonthExpenseSummary {
  monthKey: string;
  monthLabel: string;
  totalAmount: number;
  entryCount: number;
}

export interface MonthlyExpenseFyTrendPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  totalAmount: number;
  entryCount: number;
  isCurrentMonth: boolean;
}

export interface ExpenseCategoryBreakdownItem {
  categoryName: string;
  totalAmount: number;
  entryCount: number;
  percentage: number;
}

export interface MonthlyCashFlowPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  collectionsAmount: number;
  expensesAmount: number;
  netAmount: number;
  donationCount: number;
  expenseCount: number;
  isCurrentMonth: boolean;
}

/**
 * Computes current Asia/Kolkata calendar month expense total and active entry count.
 */
export function computeExpenseCurrentMonthSummary(
  expenses: DashboardExpenseInput[],
  referenceDate: Date | string = new Date()
): CurrentMonthExpenseSummary {
  const monthKey = getKolkataMonthKey(referenceDate);
  let totalAmount = 0;
  let entryCount = 0;

  for (const e of expenses) {
    if (e.deleted_at) continue;
    const normDate = normalizeIsoDate(e.expense_date);
    if (!normDate || !normDate.startsWith(monthKey)) continue;
    totalAmount += Number(e.amount) || 0;
    entryCount += 1;
  }

  return {
    monthKey,
    monthLabel: formatMonthKeyLabel(monthKey),
    totalAmount: Math.round(totalAmount * 100) / 100,
    entryCount,
  };
}

/**
 * Builds the 12-month Indian Financial Year expense series (April through March) from active expenses.
 */
export function buildMonthlyExpenseFyTrend(
  expenses: DashboardExpenseInput[],
  fyStartYear: number,
  referenceDate: Date | string = new Date()
): MonthlyExpenseFyTrendPoint[] {
  const currentMonthKey = getKolkataMonthKey(referenceDate);

  const buckets = new Map<string, { totalAmount: number; entryCount: number }>();
  const orderedMonths: Array<{ monthKey: string; shortLabel: string; fullLabel: string }> = [];

  for (let i = 0; i < 12; i += 1) {
    const monthNumber = ((3 + i) % 12) + 1;
    const year = monthNumber >= 4 ? fyStartYear : fyStartYear + 1;
    const monthKey = `${year}-${String(monthNumber).padStart(2, '0')}`;
    const shortLabel = SHORT_MONTH_NAMES[monthNumber - 1];
    orderedMonths.push({
      monthKey,
      shortLabel,
      fullLabel: `${shortLabel} ${year}`,
    });
    buckets.set(monthKey, { totalAmount: 0, entryCount: 0 });
  }

  for (const e of expenses) {
    if (e.deleted_at) continue;
    const normDate = normalizeIsoDate(e.expense_date);
    const monthKey = normDate.slice(0, 7);
    const bucket = buckets.get(monthKey);
    if (!bucket) continue;
    bucket.totalAmount += Number(e.amount) || 0;
    bucket.entryCount += 1;
  }

  return orderedMonths.map((meta) => {
    const bucket = buckets.get(meta.monthKey)!;
    return {
      monthKey: meta.monthKey,
      shortLabel: meta.shortLabel,
      fullLabel: meta.fullLabel,
      totalAmount: Math.round(bucket.totalAmount * 100) / 100,
      entryCount: bucket.entryCount,
      isCurrentMonth: meta.monthKey === currentMonthKey,
    };
  });
}

/**
 * Aggregates non-deleted Financial Year expenses by church-specific category, ranked descending.
 */
export function buildExpenseCategoryBreakdown(
  expenses: DashboardExpenseInput[]
): ExpenseCategoryBreakdownItem[] {
  const map = new Map<string, { totalAmount: number; entryCount: number }>();
  let grandTotal = 0;

  for (const e of expenses) {
    if (e.deleted_at) continue;
    const joinedCategory = Array.isArray(e.category) ? e.category[0]?.name : e.category?.name;
    const rawName = joinedCategory || e.category_name || 'Uncategorized';
    const categoryName = rawName.trim() || 'Uncategorized';
    const amount = Number(e.amount) || 0;
    grandTotal += amount;

    const current = map.get(categoryName) || { totalAmount: 0, entryCount: 0 };
    current.totalAmount += amount;
    current.entryCount += 1;
    map.set(categoryName, current);
  }

  return Array.from(map.entries())
    .map(([categoryName, stats]) => {
      const roundedAmount = Math.round(stats.totalAmount * 100) / 100;
      const percentage =
        grandTotal > 0 ? Math.round((roundedAmount / grandTotal) * 1000) / 10 : 0;
      return {
        categoryName,
        totalAmount: roundedAmount,
        entryCount: stats.entryCount,
        percentage,
      };
    })
    .sort((a, b) => {
      if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
      return a.categoryName.localeCompare(b.categoryName);
    });
}

/**
 * Combines 12-month collections and expenses into a unified Apr-Mar monthly net cash-flow trend.
 */
export function buildMonthlyCashFlowTrend(
  donations: DashboardDonationInput[],
  expenses: DashboardExpenseInput[],
  fyStartYear: number,
  referenceDate: Date | string = new Date()
): MonthlyCashFlowPoint[] {
  const donationTrend = buildMonthlyFyTrend(donations, fyStartYear, referenceDate);
  const expenseTrend = buildMonthlyExpenseFyTrend(expenses, fyStartYear, referenceDate);

  return donationTrend.map((dPoint, idx) => {
    const ePoint = expenseTrend[idx];
    const collectionsAmount = dPoint.totalAmount;
    const expensesAmount = ePoint ? ePoint.totalAmount : 0;
    return {
      monthKey: dPoint.monthKey,
      shortLabel: dPoint.shortLabel,
      fullLabel: dPoint.fullLabel,
      collectionsAmount,
      expensesAmount,
      netAmount: Math.round((collectionsAmount - expensesAmount) * 100) / 100,
      donationCount: dPoint.receiptCount,
      expenseCount: ePoint ? ePoint.entryCount : 0,
      isCurrentMonth: dPoint.isCurrentMonth,
    };
  });
}

export interface ValidateReceivingAccountParams {
  accountName: string;
  accountType: 'cash' | 'bank' | string;
  bankName?: string | null;
  accountNumberMask?: string | null;
  existingAccounts?: Array<{ id: string; account_name: string }>;
  editingAccountId?: string | null;
}

export interface ValidateReceivingAccountResult {
  valid: boolean;
  error?: string;
  normalized: {
    account_name: string;
    account_type: 'cash' | 'bank';
    bank_name: string | null;
    account_number_mask: string | null;
  };
}

/**
 * Validates and normalizes Cash & Bank Account inputs before persisting.
 */
export function validateReceivingAccountInput(
  params: ValidateReceivingAccountParams
): ValidateReceivingAccountResult {
  const cleanName = (params.accountName || '').trim();
  const cleanType = params.accountType === 'bank' ? 'bank' : params.accountType === 'cash' ? 'cash' : '';
  const cleanBank = cleanType === 'bank' ? (params.bankName || '').trim() || null : null;
  const cleanMask = cleanType === 'bank' ? (params.accountNumberMask || '').trim() || null : null;

  if (!cleanName) {
    return {
      valid: false,
      error: 'Account name is required.',
      normalized: {
        account_name: '',
        account_type: cleanType === 'bank' ? 'bank' : 'cash',
        bank_name: cleanBank,
        account_number_mask: cleanMask,
      },
    };
  }

  if (cleanName.length > 120) {
    return {
      valid: false,
      error: 'Account name cannot exceed 120 characters.',
      normalized: {
        account_name: cleanName,
        account_type: cleanType === 'bank' ? 'bank' : 'cash',
        bank_name: cleanBank,
        account_number_mask: cleanMask,
      },
    };
  }

  if (!cleanType) {
    return {
      valid: false,
      error: 'Account type must be either Cash Box or Bank Account.',
      normalized: {
        account_name: cleanName,
        account_type: 'cash',
        bank_name: null,
        account_number_mask: null,
      },
    };
  }

  const lowerName = cleanName.toLowerCase();
  const duplicate = (params.existingAccounts || []).find(
    (acc) =>
      acc.id !== params.editingAccountId &&
      (acc.account_name || '').trim().toLowerCase() === lowerName
  );
  if (duplicate) {
    return {
      valid: false,
      error: `An account named "${cleanName}" already exists for this church.`,
      normalized: {
        account_name: cleanName,
        account_type: cleanType,
        bank_name: cleanBank,
        account_number_mask: cleanMask,
      },
    };
  }

  return {
    valid: true,
    normalized: {
      account_name: cleanName,
      account_type: cleanType,
      bank_name: cleanBank,
      account_number_mask: cleanMask,
    },
  };
}

/**
 * Extracts readable error messages from Supabase PostgrestError plain objects as well as Error instances.
 */
export function extractSupabaseErrorMessage(err: unknown, fallback: string): string {
  let rawMessage = '';
  let code = '';
  let details = '';
  let hint = '';

  if (err instanceof Error) {
    rawMessage = err.message;
  } else if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string') rawMessage = obj.message;
    if (typeof obj.code === 'string') code = obj.code;
    if (typeof obj.details === 'string') details = obj.details;
    if (typeof obj.hint === 'string') hint = obj.hint;
  } else if (typeof err === 'string') {
    rawMessage = err;
  }

  const combined = `${code} ${rawMessage} ${details}`.toLowerCase();

  if (
    code === '42501' ||
    combined.includes('row-level security') ||
    combined.includes('permission denied')
  ) {
    return 'Permission denied by database security policy. Ensure you are signed in with an active Admin or Accountant session for this church.';
  }

  if (code === '23505' || combined.includes('duplicate key') || combined.includes('already exists')) {
    return rawMessage || 'A record with this name already exists for this church.';
  }

  if (
    combined.includes('jwt expired') ||
    combined.includes('invalid jwt') ||
    combined.includes('invalid api key')
  ) {
    return 'Your sign-in session has expired or Supabase API credentials are missing. Please sign out and sign back in with Google.';
  }

  if (rawMessage) {
    if (hint && !rawMessage.includes(hint)) {
      return `${rawMessage} (${hint})`;
    }
    return rawMessage;
  }

  return fallback;
}

/**
 * Constructs a canonical FinancialYearInfo object from an Indian Financial Year start year.
 */
export function buildFinancialYearInfo(startYear: number): FinancialYearInfo {
  const endYear = startYear + 1;
  const endShort = String(endYear).slice(-2);
  return {
    fyCode: `${startYear}-${endShort}`,
    label: `FY ${startYear}–${endShort}`,
    startDate: `${startYear}-04-01`,
    endDate: `${endYear}-03-31`,
    startYear,
    endYear,
  };
}

/**
 * Extracts a canonical Indian Financial Year start year from a YYYY-YY code or ISO date string.
 */
export function parseFinancialYearStartYear(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let startYear: number | null = null;
  const fyCodeMatch = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (fyCodeMatch) {
    startYear = parseInt(fyCodeMatch[1], 10);
  } else if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const parsed = getFinancialYear(trimmed);
    if (Number.isFinite(parsed.startYear)) {
      startYear = parsed.startYear;
    }
  }

  if (
    startYear !== null &&
    Number.isSafeInteger(startYear) &&
    startYear >= 1970 &&
    startYear <= 2100
  ) {
    return startYear;
  }

  return null;
}

/**
 * Builds strictly dynamic Financial Year options exclusively from years present in
 * database record dates / FY codes, optionally including the current Indian Financial Year.
 * Does NOT inject fixed historical ranges or fill empty gap years.
 */
export function buildDynamicFinancialYearOptions(
  recordDatesOrFyCodes: Array<string | null | undefined> = [],
  options: { includeCurrentFy?: boolean; referenceDate?: Date } = {}
): FinancialYearInfo[] {
  const { includeCurrentFy = true, referenceDate = new Date() } = options;
  const byStartYear = new Map<number, FinancialYearInfo>();

  if (includeCurrentFy) {
    const currentFy = getFinancialYear(referenceDate);
    byStartYear.set(currentFy.startYear, buildFinancialYearInfo(currentFy.startYear));
  }

  for (const raw of recordDatesOrFyCodes) {
    const startYear = parseFinancialYearStartYear(raw);
    if (startYear !== null && !byStartYear.has(startYear)) {
      byStartYear.set(startYear, buildFinancialYearInfo(startYear));
    }
  }

  if (byStartYear.size === 0) {
    const fallbackFy = getFinancialYear(referenceDate);
    byStartYear.set(fallbackFy.startYear, buildFinancialYearInfo(fallbackFy.startYear));
  }

  return Array.from(byStartYear.values()).sort((a, b) => b.startYear - a.startYear);
}

/**
 * Resolves the default Financial Year selection: selects the current FY if it has DB data;
 * otherwise selects the latest Financial Year that actually has DB data (falling back to
 * current FY only when the database has zero matching records).
 */
export function resolveDefaultFinancialYear(
  fyOptions: FinancialYearInfo[],
  recordDatesOrFyCodes: Array<string | null | undefined> = [],
  referenceDate: Date = new Date()
): FinancialYearInfo {
  const currentFy = getFinancialYear(referenceDate);
  const yearsWithData = new Set<number>();

  for (const raw of recordDatesOrFyCodes) {
    const startYear = parseFinancialYearStartYear(raw);
    if (startYear !== null) {
      yearsWithData.add(startYear);
    }
  }

  if (yearsWithData.has(currentFy.startYear)) {
    return fyOptions.find((f) => f.startYear === currentFy.startYear) || currentFy;
  }

  if (yearsWithData.size > 0) {
    const match = fyOptions.find((f) => yearsWithData.has(f.startYear));
    if (match) return match;
    const newestStartYear = Math.max(...Array.from(yearsWithData));
    return buildFinancialYearInfo(newestStartYear);
  }

  return fyOptions.find((f) => f.startYear === currentFy.startYear) || fyOptions[0] || currentFy;
}

/**
 * Keeps an explicit user FY choice valid, or resolves the smart DB-driven default before
 * manual selection (or when a previous selection disappears after toggling filters).
 */
export function resolveActiveFinancialYearSelection(params: {
  currentSelection: string;
  hasUserSelected: boolean;
  fyOptions: FinancialYearInfo[];
  discoveredFyInputs: Array<string | null | undefined>;
  allowAllOption?: boolean;
  referenceDate?: Date;
}): string {
  const {
    currentSelection,
    hasUserSelected,
    fyOptions,
    discoveredFyInputs,
    allowAllOption = false,
    referenceDate = new Date(),
  } = params;

  if (allowAllOption && currentSelection === 'all') {
    return 'all';
  }

  if (hasUserSelected && fyOptions.some((f) => f.fyCode === currentSelection)) {
    return currentSelection;
  }

  return resolveDefaultFinancialYear(fyOptions, discoveredFyInputs, referenceDate).fyCode;
}

/**
 * Merges standard recent financial years with any extra FYs discovered from church
 * donation/expense dates or FY codes ("YYYY-YY"), sorted newest-first without duplicates.
 */
export function mergeFinancialYearOptions(
  baseCount = 7,
  recordDatesOrFyCodes: Array<string | null | undefined> = [],
  referenceDate: Date = new Date()
): FinancialYearInfo[] {
  const byStartYear = new Map<number, FinancialYearInfo>();

  const currentFy = getFinancialYear(referenceDate);
  for (let i = 0; i < baseCount; i++) {
    const startYear = currentFy.startYear - i;
    byStartYear.set(startYear, buildFinancialYearInfo(startYear));
  }

  let minYear: number | null = null;
  let maxYear: number | null = null;

  for (const raw of recordDatesOrFyCodes) {
    const discoveredStartYear = parseFinancialYearStartYear(raw);
    if (discoveredStartYear !== null) {
      byStartYear.set(discoveredStartYear, buildFinancialYearInfo(discoveredStartYear));
      if (minYear === null || discoveredStartYear < minYear) minYear = discoveredStartYear;
      if (maxYear === null || discoveredStartYear > maxYear) maxYear = discoveredStartYear;
    }
  }

  // Fill any intermediate years between earliest and latest discovered FY
  if (minYear !== null && maxYear !== null) {
    const rangeStart = Math.min(minYear, currentFy.startYear);
    const rangeEnd = Math.max(maxYear, currentFy.startYear);
    for (let yr = rangeStart; yr <= rangeEnd; yr++) {
      if (!byStartYear.has(yr)) {
        byStartYear.set(yr, buildFinancialYearInfo(yr));
      }
    }
  }

  return Array.from(byStartYear.values()).sort((a, b) => b.startYear - a.startYear);
}

/**
 * Splits a string into user-perceived grapheme clusters so Indic scripts (like Gujarati
 * consonant + vowel sign / virama conjuncts) are never split mid-glyph during line wrapping.
 */
export function splitIntoGraphemeClusters(text: string): string[] {
  if (!text) return [];
  const IntlWithSegmenter = Intl as typeof Intl & {
    Segmenter?: new (
      locales?: string | string[],
      options?: { granularity?: 'grapheme' | 'word' | 'sentence' }
    ) => { segment: (input: string) => Iterable<{ segment: string }> };
  };

  if (typeof IntlWithSegmenter.Segmenter === 'function') {
    const segmenter = new IntlWithSegmenter.Segmenter('gu', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }

  return Array.from(text);
}

/**
 * Normalizes a date or ISO timestamp string to YYYY-MM-DD.
 */
export function normalizeIsoDate(rawDate: string | null | undefined): string {
  if (!rawDate || typeof rawDate !== 'string') return '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(rawDate.trim());
  return match ? match[1] : '';
}

/**
 * Checks whether a date or ISO timestamp falls inclusively inside [startDate, endDate].
 */
export function isDateWithinRange(
  rawDate: string | null | undefined,
  startDate: string,
  endDate: string
): boolean {
  const datePart = normalizeIsoDate(rawDate);
  const startPart = normalizeIsoDate(startDate);
  const endPart = normalizeIsoDate(endDate);
  if (!datePart || !startPart || !endPart) return false;
  const minBound = startPart <= endPart ? startPart : endPart;
  const maxBound = startPart <= endPart ? endPart : startPart;
  return datePart >= minBound && datePart <= maxBound;
}

/**
 * Formats an ISO YYYY-MM-DD date in readable Indian display style (e.g. "01 Apr 2025").
 */
export function formatIndianDisplayDate(isoDate: string): string {
  const norm = normalizeIsoDate(isoDate);
  if (!norm) return isoDate;
  const [yr, mo, dy] = norm.split('-');
  const monthIdx = parseInt(mo, 10) - 1;
  const shortMonth = SHORT_MONTH_NAMES[monthIdx] || mo;
  return `${dy} ${shortMonth} ${yr}`;
}

/**
 * Resolves the active Financial Report date window, defaulting to the selected
 * Indian Financial Year (1 April to next year 31 March) unless customized.
 */
export function resolveReportDateRange(
  fyInfo: FinancialYearInfo,
  customFrom?: string | null,
  customTo?: string | null
): {
  startDate: string;
  endDate: string;
  isCustomRange: boolean;
} {
  const fromNorm = normalizeIsoDate(customFrom);
  const toNorm = normalizeIsoDate(customTo);
  const rawStart = fromNorm || fyInfo.startDate;
  const rawEnd = toNorm || fyInfo.endDate;
  const startDate = rawStart <= rawEnd ? rawStart : rawEnd;
  const endDate = rawStart <= rawEnd ? rawEnd : rawStart;
  return {
    startDate,
    endDate,
    isCustomRange: startDate !== fyInfo.startDate || endDate !== fyInfo.endDate,
  };
}

export interface YearOverYearDelta {
  currentAmount: number;
  previousAmount: number;
  difference: number;
  percentageChange: number | null;
}

/**
 * Computes rounded Year-over-Year difference and percentage change.
 * Returns percentageChange = null when the prior-year baseline is 0.
 */
export function computeYearOverYearDelta(
  currentAmount: number,
  previousAmount: number
): YearOverYearDelta {
  const curr = Math.round((Number(currentAmount) || 0) * 100) / 100;
  const prev = Math.round((Number(previousAmount) || 0) * 100) / 100;
  const difference = Math.round((curr - prev) * 100) / 100;
  const percentageChange =
    Math.abs(prev) > 0.005
      ? Math.round(((curr - prev) / Math.abs(prev)) * 1000) / 10
      : null;

  return {
    currentAmount: curr,
    previousAmount: prev,
    difference,
    percentageChange,
  };
}

export interface MonthlyComparisonPoint {
  monthIndex: number; // 0 (Apr) .. 11 (Mar)
  shortLabel: string;
  currentMonthKey: string;
  currentFullLabel: string;
  currentAmount: number;
  currentCount: number;
  previousMonthKey: string;
  previousFullLabel: string;
  previousAmount: number;
  previousCount: number;
  difference: number;
  percentageChange: number | null;
  isCurrentMonth: boolean;
}

/**
 * Pairs selected FY (April–March) monthly donations against the previous FY (startYear - 1).
 */
export function buildMonthlyDonationComparison(
  currentDonations: DashboardDonationInput[],
  previousDonations: DashboardDonationInput[],
  fyStartYear: number,
  referenceDate: Date | string = new Date()
): MonthlyComparisonPoint[] {
  const currentSeries = buildMonthlyFyTrend(currentDonations, fyStartYear, referenceDate);
  const previousSeries = buildMonthlyFyTrend(previousDonations, fyStartYear - 1, referenceDate);

  return currentSeries.map((curr, idx) => {
    const prev = previousSeries[idx];
    const delta = computeYearOverYearDelta(curr.totalAmount, prev?.totalAmount || 0);
    return {
      monthIndex: idx,
      shortLabel: curr.shortLabel,
      currentMonthKey: curr.monthKey,
      currentFullLabel: curr.fullLabel,
      currentAmount: delta.currentAmount,
      currentCount: curr.receiptCount,
      previousMonthKey: prev?.monthKey || '',
      previousFullLabel: prev?.fullLabel || '',
      previousAmount: delta.previousAmount,
      previousCount: prev?.receiptCount || 0,
      difference: delta.difference,
      percentageChange: delta.percentageChange,
      isCurrentMonth: curr.isCurrentMonth,
    };
  });
}

/**
 * Pairs selected FY (April–March) monthly expenses against the previous FY (startYear - 1).
 */
export function buildMonthlyExpenseComparison(
  currentExpenses: DashboardExpenseInput[],
  previousExpenses: DashboardExpenseInput[],
  fyStartYear: number,
  referenceDate: Date | string = new Date()
): MonthlyComparisonPoint[] {
  const currentSeries = buildMonthlyExpenseFyTrend(currentExpenses, fyStartYear, referenceDate);
  const previousSeries = buildMonthlyExpenseFyTrend(
    previousExpenses,
    fyStartYear - 1,
    referenceDate
  );

  return currentSeries.map((curr, idx) => {
    const prev = previousSeries[idx];
    const delta = computeYearOverYearDelta(curr.totalAmount, prev?.totalAmount || 0);
    return {
      monthIndex: idx,
      shortLabel: curr.shortLabel,
      currentMonthKey: curr.monthKey,
      currentFullLabel: curr.fullLabel,
      currentAmount: delta.currentAmount,
      currentCount: curr.entryCount,
      previousMonthKey: prev?.monthKey || '',
      previousFullLabel: prev?.fullLabel || '',
      previousAmount: delta.previousAmount,
      previousCount: prev?.entryCount || 0,
      difference: delta.difference,
      percentageChange: delta.percentageChange,
      isCurrentMonth: curr.isCurrentMonth,
    };
  });
}

export interface MonthlyCashFlowComparisonPoint {
  monthIndex: number;
  shortLabel: string;
  currentMonthKey: string;
  currentFullLabel: string;
  previousMonthKey: string;
  previousFullLabel: string;
  collectionsAmount: number;
  expensesAmount: number;
  netAmount: number;
  previousCollectionsAmount: number;
  previousExpensesAmount: number;
  previousNetAmount: number;
  donationCount: number;
  expenseCount: number;
  previousDonationCount: number;
  previousExpenseCount: number;
  isCurrentMonth: boolean;
}

/**
 * Combines selected FY and previous FY monthly collections, expenses, and net cash flow (Apr–Mar).
 */
export function buildMonthlyCashFlowComparison(
  currentDonations: DashboardDonationInput[],
  currentExpenses: DashboardExpenseInput[],
  previousDonations: DashboardDonationInput[],
  previousExpenses: DashboardExpenseInput[],
  fyStartYear: number,
  referenceDate: Date | string = new Date()
): MonthlyCashFlowComparisonPoint[] {
  const currentFlow = buildMonthlyCashFlowTrend(
    currentDonations,
    currentExpenses,
    fyStartYear,
    referenceDate
  );
  const previousFlow = buildMonthlyCashFlowTrend(
    previousDonations,
    previousExpenses,
    fyStartYear - 1,
    referenceDate
  );

  return currentFlow.map((curr, idx) => {
    const prev = previousFlow[idx];
    return {
      monthIndex: idx,
      shortLabel: curr.shortLabel,
      currentMonthKey: curr.monthKey,
      currentFullLabel: curr.fullLabel,
      previousMonthKey: prev?.monthKey || '',
      previousFullLabel: prev?.fullLabel || '',
      collectionsAmount: curr.collectionsAmount,
      expensesAmount: curr.expensesAmount,
      netAmount: curr.netAmount,
      previousCollectionsAmount: prev?.collectionsAmount || 0,
      previousExpensesAmount: prev?.expensesAmount || 0,
      previousNetAmount: prev?.netAmount || 0,
      donationCount: curr.donationCount,
      expenseCount: curr.expenseCount,
      previousDonationCount: prev?.donationCount || 0,
      previousExpenseCount: prev?.expenseCount || 0,
      isCurrentMonth: curr.isCurrentMonth,
    };
  });
}

export const URLVANISH_API_BASE_URL = 'https://urlvanish.com/api/shorten';

/**
 * Validates that a candidate target URL is a well-formed HTTP/HTTPS member portal link
 * with a non-empty access token and no embedded credentials.
 */
export function validateMemberPortalTargetUrl(rawUrl: string | null | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Portal link URL is required.' };
  }
  if (trimmed.length > 2048) {
    return { valid: false, normalized: trimmed, error: 'Portal link URL exceeds maximum allowed length.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: trimmed, error: 'Invalid portal link URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, normalized: trimmed, error: 'Portal link URL must use HTTP or HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, normalized: trimmed, error: 'Portal link URL must not embed credentials.' };
  }

  if (!parsed.pathname.includes('/member-portal')) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Only Church Member Portal links can be shortened through this service.',
    };
  }

  const token = (parsed.searchParams.get('token') || '').trim();
  if (!token) {
    return { valid: false, normalized: trimmed, error: 'Portal link is missing its single-use token.' };
  }

  return { valid: true, normalized: parsed.toString() };
}

/**
 * Validates an optional UrlVanish API key (whitespace-free token up to 512 chars).
 */
export function validateUrlVanishApiKey(rawKey: string | null | undefined): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = (rawKey || '').trim();
  if (!normalized) {
    return { valid: true, normalized: '' };
  }
  if (/\s/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'UrlVanish API key must not contain spaces or line breaks.',
    };
  }
  if (normalized.length < 4 || normalized.length > 512) {
    return {
      valid: false,
      normalized,
      error: 'UrlVanish API key must be between 4 and 512 characters.',
    };
  }
  return { valid: true, normalized };
}

/**
 * Validates that a shortened URL returned by UrlVanish is a safe HTTPS URL
 * with no embedded credentials or private/loopback target hosts.
 */
export function validateSafeShortenedUrl(rawUrl: string | null | undefined): string | null {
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

/**
 * Parses a JSON or plain-text response from UrlVanish (`/api/shorten`)
 * and validates the resulting shortened HTTPS URL.
 */
export function parseUrlVanishResponse(rawText: string): {
  ok: boolean;
  shortUrl?: string;
  alias?: string;
  error?: string;
} {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'UrlVanish returned an empty response.' };
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const rawError =
        (typeof parsed.error === 'string' && parsed.error.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        '';

      const candidateRaw =
        (typeof parsed.shorturl === 'string' && parsed.shorturl) ||
        (typeof parsed.shortUrl === 'string' && parsed.shortUrl) ||
        (typeof parsed.short_url === 'string' && parsed.short_url) ||
        (typeof parsed.url === 'string' && parsed.url) ||
        (typeof parsed.link === 'string' && parsed.link) ||
        '';

      const safeUrl = validateSafeShortenedUrl(candidateRaw);
      if (safeUrl) {
        const alias = typeof parsed.alias === 'string' ? parsed.alias.trim() : undefined;
        return { ok: true, shortUrl: safeUrl, alias };
      }

      return {
        ok: false,
        error: rawError || 'UrlVanish did not return a valid shortened HTTPS URL.',
      };
    } catch {
      return { ok: false, error: 'UrlVanish returned malformed JSON.' };
    }
  }

  const safeSimpleUrl = validateSafeShortenedUrl(trimmed);
  if (safeSimpleUrl) {
    return { ok: true, shortUrl: safeSimpleUrl };
  }

  return { ok: false, error: 'UrlVanish returned an unexpected non-URL response.' };
}

export interface LeaderboardPreferences {
  mask_member_names: boolean;
  show_to_members: boolean;
  show_in_share_links: boolean;
}

export const DEFAULT_LEADERBOARD_PREFERENCES: LeaderboardPreferences = {
  mask_member_names: false,
  show_to_members: true,
  show_in_share_links: true,
};

/**
 * Safely normalizes per-church leaderboard privacy & visibility settings from JSON/storage.
 */
export function normalizeLeaderboardPreferences(raw: unknown): LeaderboardPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_LEADERBOARD_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    mask_member_names:
      typeof obj.mask_member_names === 'boolean'
        ? obj.mask_member_names
        : DEFAULT_LEADERBOARD_PREFERENCES.mask_member_names,
    show_to_members:
      typeof obj.show_to_members === 'boolean'
        ? obj.show_to_members
        : DEFAULT_LEADERBOARD_PREFERENCES.show_to_members,
    show_in_share_links:
      typeof obj.show_in_share_links === 'boolean'
        ? obj.show_in_share_links
        : DEFAULT_LEADERBOARD_PREFERENCES.show_in_share_links,
  };
}

/**
 * Masks a donor's full name for member/portal leaderboards using partial masking:
 * preserves the first grapheme cluster of each word and replaces the remainder with '***'
 * (e.g. "Rajan Kumar" -> "R*** K***", "Mary" -> "M***").
 */
export function maskLeaderboardDonorName(fullName: string | null | undefined): string {
  const cleaned = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'M***';

  const words = cleaned.split(' ').filter(Boolean);
  if (words.length === 0) return 'M***';

  return words
    .map((word) => {
      const clusters = splitIntoGraphemeClusters(word);
      const first = clusters[0] || Array.from(word)[0] || 'M';
      return `${first}***`;
    })
    .join(' ');
}

/**
 * Sorts active receiving accounts so Cash accounts appear first (alphabetically within type).
 */
export function sortReceivingAccountsCashFirst<
  T extends { account_type: string; account_name: string }
>(accounts: readonly T[]): T[] {
  return [...accounts].sort((a, b) => {
    const aIsCash = (a.account_type || '').trim().toLowerCase() === 'cash';
    const bIsCash = (b.account_type || '').trim().toLowerCase() === 'cash';
    if (aIsCash !== bIsCash) {
      return aIsCash ? -1 : 1;
    }
    return (a.account_name || '').localeCompare(b.account_name || '', undefined, {
      sensitivity: 'base',
    });
  });
}

/**
 * Picks the default Receiving Account ID giving priority to account_type = 'cash'.
 */
export function pickDefaultCashReceivingAccountId<
  T extends { id: string; account_type: string; account_name: string }
>(accounts: readonly T[]): string {
  const sorted = sortReceivingAccountsCashFirst(accounts);
  return sorted.length > 0 ? sorted[0].id : '';
}

/**
 * Filters donation categories by name or description, prioritizing prefix matches on name.
 */
export function filterDonationCategories<
  T extends { name: string; description?: string | null }
>(categories: readonly T[], query: string): T[] {
  const clean = (query || '').trim().toLowerCase();
  if (!clean) return [...categories];

  const prefixMatches: T[] = [];
  const otherMatches: T[] = [];

  for (const cat of categories) {
    const nameLower = (cat.name || '').toLowerCase();
    const descLower = (cat.description || '').toLowerCase();
    if (nameLower.startsWith(clean)) {
      prefixMatches.push(cat);
    } else if (nameLower.includes(clean) || descLower.includes(clean)) {
      otherMatches.push(cat);
    }
  }

  return [...prefixMatches, ...otherMatches];
}

/**
 * Builds a deduplicated, alphabetically sorted list of unique Payee / Vendor names
 * from church expense records (collapses internal whitespace and deduplicates case-insensitively).
 */
export function buildPayeeSuggestions(rawValues: Array<string | null | undefined>): string[] {
  return buildVillageSuggestions(rawValues);
}

/**
 * Filters church payee/vendor suggestions against user input, prioritizing prefix matches,
 * and indicates whether the trimmed value represents a brand-new payee entry.
 */
export function filterPayeeSuggestions(
  suggestions: string[],
  query: string
): {
  matches: string[];
  canAddNew: boolean;
  trimmedQuery: string;
} {
  return filterVillageSuggestions(suggestions, query);
}

/**
 * Returns true for church staff roles (Accountant, Analytics, Collector)
 * that receive a personal Member-style "My Donations" view & Dashboard switcher
 * alongside their staff responsibilities.
 */
export function canAccessPersonalDonationView(role: UserRole | 'none'): boolean {
  return role === 'accountant' || role === 'analytics' || role === 'collector';
}

/**
 * Returns true for roles authorized to generate congregation-wide bulk reports
 * (Platform Admin, Accountant, Analytics). Collectors and Members only generate personal statements.
 */
export function canGenerateBulkFinancialReports(role: UserRole | 'none'): boolean {
  return role === 'platform_admin' || role === 'accountant' || role === 'analytics';
}

/**
 * Returns true for roles authorized to view active member birthday details on the Church Dashboard
 * (Platform Admin, Accountant, Analytics). Strictly denied for Collectors and Members.
 */
export function canViewMemberBirthdays(role: UserRole | 'none'): boolean {
  return role === 'platform_admin' || role === 'accountant' || role === 'analytics';
}

export interface WeekDaySlot {
  isoDate: string; // YYYY-MM-DD
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekdayShort: string; // Mon..Sun
  displayDate: string; // e.g. "Mon, 30 Nov"
  isToday: boolean;
}

export interface CurrentWeekRange {
  todayIso: string;
  mondayIso: string;
  sundayIso: string;
  rangeLabel: string; // e.g. "30 Nov – 06 Dec 2026"
  weekDays: WeekDaySlot[];
}

export interface MemberBirthdayInput {
  id: string;
  full_name: string;
  membership_status: string | null | undefined;
  date_of_birth: string | null | undefined;
}

export interface WeeklyMemberBirthdayEntry {
  id: string;
  fullName: string;
  birthdayIso: string;
  weekdayShort: string;
  displayDate: string;
  turningAge: number;
  isToday: boolean;
}

const WEEKDAY_MON_TO_SUN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function isGregorianLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function resolveIstReferenceIsoDate(referenceDate?: Date | string): string {
  if (typeof referenceDate === 'string') {
    const norm = normalizeIsoDate(referenceDate);
    if (norm) return norm;
    const parsed = new Date(referenceDate);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    }
  } else if (referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())) {
    return referenceDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function formatUtcPartsToIso(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Computes the current calendar week from Monday through Sunday in Asia/Kolkata timezone.
 */
export function getCurrentWeekMondayToSunday(referenceDate?: Date | string): CurrentWeekRange {
  const todayIso = resolveIstReferenceIsoDate(referenceDate);
  const [yrStr, moStr, dyStr] = todayIso.split('-');
  const refYear = parseInt(yrStr, 10);
  const refMonth = parseInt(moStr, 10);
  const refDay = parseInt(dyStr, 10);

  const refUtc = new Date(Date.UTC(refYear, refMonth - 1, refDay));
  // JS getUTCDay(): 0 = Sun, 1 = Mon, ..., 6 = Sat -> offset from Monday (0..6)
  const offsetFromMonday = (refUtc.getUTCDay() + 6) % 7;

  const weekDays: WeekDaySlot[] = [];
  for (let i = 0; i < 7; i++) {
    const slotUtc = new Date(Date.UTC(refYear, refMonth - 1, refDay - offsetFromMonday + i));
    const year = slotUtc.getUTCFullYear();
    const month = slotUtc.getUTCMonth() + 1;
    const day = slotUtc.getUTCDate();
    const isoDate = formatUtcPartsToIso(year, month, day);
    const weekdayShort = WEEKDAY_MON_TO_SUN[i];
    const shortMonth = SHORT_MONTH_NAMES[month - 1] || String(month);
    const dayPadded = String(day).padStart(2, '0');
    weekDays.push({
      isoDate,
      year,
      month,
      day,
      weekdayShort,
      displayDate: `${weekdayShort}, ${dayPadded} ${shortMonth}`,
      isToday: isoDate === todayIso,
    });
  }

  const mon = weekDays[0];
  const sun = weekDays[6];
  const monShortMonth = SHORT_MONTH_NAMES[mon.month - 1] || String(mon.month);
  const sunShortMonth = SHORT_MONTH_NAMES[sun.month - 1] || String(sun.month);
  const monDay = String(mon.day).padStart(2, '0');
  const sunDay = String(sun.day).padStart(2, '0');

  const rangeLabel =
    mon.year === sun.year
      ? `${monDay} ${monShortMonth} – ${sunDay} ${sunShortMonth} ${sun.year}`
      : `${monDay} ${monShortMonth} ${mon.year} – ${sunDay} ${sunShortMonth} ${sun.year}`;

  return {
    todayIso,
    mondayIso: mon.isoDate,
    sundayIso: sun.isoDate,
    rangeLabel,
    weekDays,
  };
}

/**
 * Filters active church members whose birthday falls in the current Monday–Sunday week,
 * computing turning age on that birthday date and sorting chronologically (Mon → Sun).
 */
export function getWeeklyActiveMemberBirthdays(
  members: readonly MemberBirthdayInput[],
  referenceDate?: Date | string
): {
  weekRange: CurrentWeekRange;
  birthdays: WeeklyMemberBirthdayEntry[];
} {
  const weekRange = getCurrentWeekMondayToSunday(referenceDate);
  const birthdays: WeeklyMemberBirthdayEntry[] = [];

  for (const member of members) {
    if (!member || member.membership_status !== 'active') continue;
    const normalizedDob = normalizeIsoDate(member.date_of_birth);
    if (!normalizedDob) continue;

    const [byStr, bmStr, bdStr] = normalizedDob.split('-');
    const birthYear = parseInt(byStr, 10);
    const birthMonth = parseInt(bmStr, 10);
    const birthDay = parseInt(bdStr, 10);

    // Validate genuine calendar DOB
    const dobCheck = new Date(Date.UTC(birthYear, birthMonth - 1, birthDay));
    if (
      dobCheck.getUTCFullYear() !== birthYear ||
      dobCheck.getUTCMonth() !== birthMonth - 1 ||
      dobCheck.getUTCDate() !== birthDay
    ) {
      continue;
    }

    const matchingSlot = weekRange.weekDays.find((slot) => {
      if (slot.month === birthMonth && slot.day === birthDay) {
        return true;
      }
      // Observe Feb 29 birthdays on Feb 28 in non-leap years
      if (
        birthMonth === 2 &&
        birthDay === 29 &&
        !isGregorianLeapYear(slot.year) &&
        slot.month === 2 &&
        slot.day === 28
      ) {
        return true;
      }
      return false;
    });

    if (!matchingSlot) continue;

    const turningAge = matchingSlot.year - birthYear;
    if (turningAge < 0 || turningAge > 150) continue;

    const fullName = (member.full_name || '').trim() || 'Member';
    birthdays.push({
      id: member.id,
      fullName,
      birthdayIso: matchingSlot.isoDate,
      weekdayShort: matchingSlot.weekdayShort,
      displayDate: matchingSlot.displayDate,
      turningAge,
      isToday: matchingSlot.isToday,
    });
  }

  birthdays.sort((a, b) => {
    if (a.birthdayIso !== b.birthdayIso) {
      return a.birthdayIso.localeCompare(b.birthdayIso);
    }
    const nameCmp = a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
    if (nameCmp !== 0) return nameCmp;
    return a.id.localeCompare(b.id);
  });

  return {
    weekRange,
    birthdays,
  };
}

export interface ValidateOpeningBalanceParams {
  openingBalance: string | number | null | undefined;
  openingDate: string | null | undefined;
  notes?: string | null | undefined;
  defaultOpeningDate?: string;
}

export interface ValidateOpeningBalanceResult {
  valid: boolean;
  error?: string;
  normalized: {
    opening_balance: number;
    opening_date: string;
    notes: string | null;
  };
}

function isStrictCalendarIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const day = parseInt(dStr, 10);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Validates and normalizes an account opening balance entry (non-negative INR, valid YYYY-MM-DD date).
 */
export function validateAccountOpeningBalanceInput(
  params: ValidateOpeningBalanceParams
): ValidateOpeningBalanceResult {
  const fallbackDate =
    params.defaultOpeningDate && isStrictCalendarIsoDate(params.defaultOpeningDate)
      ? params.defaultOpeningDate
      : getFinancialYear(new Date()).startDate;

  const rawDate = (params.openingDate || '').trim() || fallbackDate;
  const rawBalanceStr =
    typeof params.openingBalance === 'number'
      ? String(params.openingBalance)
      : (params.openingBalance || '').trim();
  const cleanNotes = (params.notes || '').trim() || null;

  let parsedAmount = 0;
  if (rawBalanceStr !== '') {
    const cleanedNumeric = rawBalanceStr.replace(/,/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(cleanedNumeric)) {
      return {
        valid: false,
        error: 'Opening balance must be a valid number (₹0 or greater).',
        normalized: {
          opening_balance: 0,
          opening_date: isStrictCalendarIsoDate(rawDate) ? rawDate : fallbackDate,
          notes: cleanNotes,
        },
      };
    }
    parsedAmount = Number(cleanedNumeric);
  }

  if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
    return {
      valid: false,
      error: 'Opening balance cannot be negative.',
      normalized: {
        opening_balance: 0,
        opening_date: isStrictCalendarIsoDate(rawDate) ? rawDate : fallbackDate,
        notes: cleanNotes,
      },
    };
  }

  if (parsedAmount > 999999999999.99) {
    return {
      valid: false,
      error: 'Opening balance exceeds the maximum supported amount.',
      normalized: {
        opening_balance: 0,
        opening_date: isStrictCalendarIsoDate(rawDate) ? rawDate : fallbackDate,
        notes: cleanNotes,
      },
    };
  }

  if (!isStrictCalendarIsoDate(rawDate)) {
    return {
      valid: false,
      error: 'Please enter a valid opening balance date (YYYY-MM-DD).',
      normalized: {
        opening_balance: roundCurrency(parsedAmount),
        opening_date: fallbackDate,
        notes: cleanNotes,
      },
    };
  }

  return {
    valid: true,
    normalized: {
      opening_balance: roundCurrency(parsedAmount),
      opening_date: rawDate,
      notes: cleanNotes,
    },
  };
}

export interface FundAccountInput {
  id: string;
  account_name: string;
  account_type: 'cash' | 'bank';
  bank_name?: string | null;
  account_number_mask?: string | null;
  is_active?: boolean;
}

export interface AccountOpeningBalanceInput {
  receiving_account_id: string;
  opening_balance: number;
  opening_date: string;
  notes?: string | null;
}

export interface FundDonationInput {
  amount: number | string;
  donation_date: string;
  receiving_account_id?: string | null;
  deleted_at?: string | null;
}

export interface FundExpenseInput {
  amount: number | string;
  expense_date: string;
  paid_from_account_id?: string | null;
  deleted_at?: string | null;
}

export interface AccountFundBalanceSummary {
  accountId: string;
  accountName: string;
  accountType: 'cash' | 'bank';
  bankName: string | null;
  accountNumberMask: string | null;
  isActive: boolean;
  hasOpeningRecord: boolean;
  baseOpeningBalance: number;
  baseOpeningDate: string | null;
  openingNotes: string | null;
  isBeforeOpeningDate: boolean;
  openingBalance: number;
  periodCollections: number;
  periodExpenses: number;
  netMovement: number;
  closingBalance: number;
}

export interface ChurchFundBalancesSummary {
  accounts: AccountFundBalanceSummary[];
  totals: {
    openingBalance: number;
    collections: number;
    expenses: number;
    netMovement: number;
    closingBalance: number;
  };
  hasAnyOpeningRecord: boolean;
  earliestOpeningDate: string | null;
}

export function getEarliestOpeningBalanceDate(
  openingBalances: AccountOpeningBalanceInput[]
): string | null {
  let earliest: string | null = null;
  for (const row of openingBalances || []) {
    const dt = (row.opening_date || '').slice(0, 10);
    if (!isStrictCalendarIsoDate(dt)) continue;
    if (!earliest || dt < earliest) {
      earliest = dt;
    }
  }
  return earliest;
}

/**
 * Computes opening, period collections/expenses, and closing/current fund balances per receiving account
 * with automatic carry-forward across Indian Financial Years after each account's opening_date.
 */
export function computeAccountFundBalances(params: {
  accounts: FundAccountInput[];
  openingBalances: AccountOpeningBalanceInput[];
  donations: FundDonationInput[];
  expenses: FundExpenseInput[];
  periodStart: string;
  periodEnd: string;
}): ChurchFundBalancesSummary {
  const { accounts, openingBalances, donations, expenses, periodStart, periodEnd } = params;

  const openingMap = new Map<string, AccountOpeningBalanceInput>();
  for (const ob of openingBalances || []) {
    if (ob.receiving_account_id) {
      openingMap.set(ob.receiving_account_id, ob);
    }
  }

  const activeDonationsByAccount = new Map<string, Array<{ date: string; amount: number }>>();
  for (const d of donations || []) {
    if (d.deleted_at || !d.receiving_account_id) continue;
    const dateKey = (d.donation_date || '').slice(0, 10);
    if (!dateKey) continue;
    const amt = Number(d.amount) || 0;
    const list = activeDonationsByAccount.get(d.receiving_account_id) || [];
    list.push({ date: dateKey, amount: amt });
    activeDonationsByAccount.set(d.receiving_account_id, list);
  }

  const activeExpensesByAccount = new Map<string, Array<{ date: string; amount: number }>>();
  for (const e of expenses || []) {
    if (e.deleted_at || !e.paid_from_account_id) continue;
    const dateKey = (e.expense_date || '').slice(0, 10);
    if (!dateKey) continue;
    const amt = Number(e.amount) || 0;
    const list = activeExpensesByAccount.get(e.paid_from_account_id) || [];
    list.push({ date: dateKey, amount: amt });
    activeExpensesByAccount.set(e.paid_from_account_id, list);
  }

  const sortedAccounts = [...(accounts || [])].sort((a, b) =>
    (a.account_name || '').localeCompare(b.account_name || '', undefined, { sensitivity: 'base' })
  );

  const accountSummaries: AccountFundBalanceSummary[] = [];
  let totalOpening = 0;
  let totalCollections = 0;
  let totalExpenses = 0;
  let totalClosing = 0;

  for (const acc of sortedAccounts) {
    const ob = openingMap.get(acc.id);
    const hasOpeningRecord = Boolean(ob);
    const baseOpeningBalance = ob ? roundCurrency(Number(ob.opening_balance) || 0) : 0;
    const baseOpeningDate = ob?.opening_date ? ob.opening_date.slice(0, 10) : null;
    const accDonations = activeDonationsByAccount.get(acc.id) || [];
    const accExpenses = activeExpensesByAccount.get(acc.id) || [];

    let openingBalance = 0;
    let periodCollections = 0;
    let periodExpenses = 0;
    let isBeforeOpeningDate = false;

    if (!hasOpeningRecord || !baseOpeningDate) {
      for (const d of accDonations) {
        if (d.date >= periodStart && d.date <= periodEnd) {
          periodCollections += d.amount;
        }
      }
      for (const e of accExpenses) {
        if (e.date >= periodStart && e.date <= periodEnd) {
          periodExpenses += e.amount;
        }
      }
    } else if (periodEnd < baseOpeningDate) {
      isBeforeOpeningDate = true;
      for (const d of accDonations) {
        if (d.date >= periodStart && d.date <= periodEnd) {
          periodCollections += d.amount;
        }
      }
      for (const e of accExpenses) {
        if (e.date >= periodStart && e.date <= periodEnd) {
          periodExpenses += e.amount;
        }
      }
    } else if (baseOpeningDate <= periodStart) {
      let priorInflows = 0;
      let priorOutflows = 0;
      for (const d of accDonations) {
        if (d.date >= baseOpeningDate && d.date < periodStart) {
          priorInflows += d.amount;
        } else if (d.date >= periodStart && d.date <= periodEnd) {
          periodCollections += d.amount;
        }
      }
      for (const e of accExpenses) {
        if (e.date >= baseOpeningDate && e.date < periodStart) {
          priorOutflows += e.amount;
        } else if (e.date >= periodStart && e.date <= periodEnd) {
          periodExpenses += e.amount;
        }
      }
      openingBalance = roundCurrency(baseOpeningBalance + priorInflows - priorOutflows);
    } else {
      // baseOpeningDate sits inside [periodStart, periodEnd]
      openingBalance = baseOpeningBalance;
      for (const d of accDonations) {
        if (d.date >= baseOpeningDate && d.date <= periodEnd) {
          periodCollections += d.amount;
        }
      }
      for (const e of accExpenses) {
        if (e.date >= baseOpeningDate && e.date <= periodEnd) {
          periodExpenses += e.amount;
        }
      }
    }

    openingBalance = roundCurrency(openingBalance);
    periodCollections = roundCurrency(periodCollections);
    periodExpenses = roundCurrency(periodExpenses);
    const netMovement = roundCurrency(periodCollections - periodExpenses);
    const closingBalance = roundCurrency(openingBalance + netMovement);

    totalOpening += openingBalance;
    totalCollections += periodCollections;
    totalExpenses += periodExpenses;
    totalClosing += closingBalance;

    accountSummaries.push({
      accountId: acc.id,
      accountName: acc.account_name,
      accountType: acc.account_type,
      bankName: acc.bank_name ?? null,
      accountNumberMask: acc.account_number_mask ?? null,
      isActive: acc.is_active !== false,
      hasOpeningRecord,
      baseOpeningBalance,
      baseOpeningDate,
      openingNotes: ob?.notes ?? null,
      isBeforeOpeningDate,
      openingBalance,
      periodCollections,
      periodExpenses,
      netMovement,
      closingBalance,
    });
  }

  return {
    accounts: accountSummaries,
    totals: {
      openingBalance: roundCurrency(totalOpening),
      collections: roundCurrency(totalCollections),
      expenses: roundCurrency(totalExpenses),
      netMovement: roundCurrency(totalCollections - totalExpenses),
      closingBalance: roundCurrency(totalClosing),
    },
    hasAnyOpeningRecord: openingBalances.length > 0,
    earliestOpeningDate: getEarliestOpeningBalanceDate(openingBalances),
  };
}

