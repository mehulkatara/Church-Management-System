import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFinancialYear,
  normalizeIsoDate,
  isDateWithinRange,
  formatIndianDisplayDate,
  resolveReportDateRange,
  normalizeReceiptNumber,
  validateReceiptNumber,
  buildAutoReceiptPrefix,
  sanitizeReceiptDigitsInput,
  validateNumericReceiptSuffix,
  buildFullReceiptNumber,
  extractReceiptSuffixDigits,
  formatReceiptDisplay,
  matchesReceiptSearch,
  calculateRankings,
  validateMemberStatusChange,
  checkRolePermission,
  validateGender,
  formatSmsMessage,
  sanitizeExcelCell,
  formatINR,
  validateDateOfBirth,
  normalizePhoneNumber,
  validateOnboardingProfile,
  resolveReviewedField,
  validateMemberSelfProfileUpdate,
  validateNewChurchMember,
  buildVillageSuggestions,
  filterVillageSuggestions,
  getHighestChurchRole,
  getAssignableStaffRoles,
  canManageStaffAssignmentStatus,
  validateReceivingAccountInput,
  extractSupabaseErrorMessage,
  canSwitchActiveChurch,
  mergeFinancialYearOptions,
  buildDynamicFinancialYearOptions,
  resolveDefaultFinancialYear,
  resolveActiveFinancialYearSelection,
  splitIntoGraphemeClusters,
  computeYearOverYearDelta,
  buildMonthlyDonationComparison,
  buildMonthlyExpenseComparison,
  buildMonthlyCashFlowComparison,
  isReviewFieldChoiceValid,
  filterMembersForMapping,
} from './domain-logic';
import { fetchAllPages } from './supabase-pagination';

test('Financial Year boundary: 31 March falls into ending FY, 1 April falls into next FY', () => {
  // March 31, 2026 is the last day of FY 2025-26
  const fyMarch31 = getFinancialYear('2026-03-31');
  assert.equal(fyMarch31.fyCode, '2025-26');
  assert.equal(fyMarch31.label, 'FY 2025–26');
  assert.equal(fyMarch31.startDate, '2025-04-01');
  assert.equal(fyMarch31.endDate, '2026-03-31');

  // April 1, 2026 is the first day of FY 2026-27
  const fyApril1 = getFinancialYear('2026-04-01');
  assert.equal(fyApril1.fyCode, '2026-27');
  assert.equal(fyApril1.label, 'FY 2026–27');
  assert.equal(fyApril1.startDate, '2026-04-01');
  assert.equal(fyApril1.endDate, '2027-03-31');

  // Mid-year check: November 8, 2026
  const fyNov = getFinancialYear('2026-11-08');
  assert.equal(fyNov.fyCode, '2026-27');

  // UTC timestamp that is already April 1 in Asia/Kolkata (March 31 19:00 UTC = April 1 00:30 IST)
  const istRollover = getFinancialYear(new Date('2026-03-31T19:00:00Z'));
  assert.equal(istRollover.fyCode, '2026-27');
  assert.equal(istRollover.startDate, '2026-04-01');
  assert.equal(istRollover.endDate, '2027-03-31');

  // Normalized ISO date range checks include March 31 timestamps and exclude Jan-Mar from next FY
  assert.equal(normalizeIsoDate('2026-03-31T14:22:00Z'), '2026-03-31');
  assert.equal(isDateWithinRange('2026-03-31T14:22:00Z', '2025-04-01', '2026-03-31'), true);
  assert.equal(isDateWithinRange('2026-02-15', '2025-04-01', '2026-03-31'), true);
  assert.equal(isDateWithinRange('2026-02-15', '2026-04-01', '2027-03-31'), false);
  assert.equal(formatIndianDisplayDate('2025-04-01'), '01 Apr 2025');

  const fullFyRange = resolveReportDateRange(fyMarch31);
  assert.equal(fullFyRange.startDate, '2025-04-01');
  assert.equal(fullFyRange.endDate, '2026-03-31');
  assert.equal(fullFyRange.isCustomRange, false);

  const customRange = resolveReportDateRange(fyMarch31, '2026-03-31', '2026-01-01');
  assert.equal(customRange.startDate, '2026-01-01');
  assert.equal(customRange.endDate, '2026-03-31');
  assert.equal(customRange.isCustomRange, true);
});

test('Receipt number normalization trims whitespace and lowercases cleanly', () => {
  assert.equal(normalizeReceiptNumber('  GBC-CHN/2026-27/125  '), 'gbc-chn/2026-27/125');
  assert.equal(normalizeReceiptNumber('CH1/2026-27/42'), 'ch1/2026-27/42');
});

test('Receipt number validation checks required non-blank values', () => {
  assert.equal(validateReceiptNumber('').valid, false);
  assert.equal(validateReceiptNumber('   ').valid, false);
  assert.equal(validateReceiptNumber(null).valid, false);
  const ok = validateReceiptNumber('GBC-CHN/2026-27/456');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'gbc-chn/2026-27/456');
});

test('Automatic receipt prefix uses church code and financial year from donation date with numeric-only suffix (no leading zeros)', () => {
  assert.equal(buildAutoReceiptPrefix('gbc-chn', '2026-03-31'), 'GBC-CHN/2025-26/');
  assert.equal(buildAutoReceiptPrefix('gbc-chn', '2026-04-01'), 'GBC-CHN/2026-27/');

  // Sanitization strips non-digits and leading zeros
  assert.equal(sanitizeReceiptDigitsInput('0042'), '42');
  assert.equal(sanitizeReceiptDigitsInput('abc0142xyz'), '142');
  assert.equal(sanitizeReceiptDigitsInput('000'), '');
  assert.equal(sanitizeReceiptDigitsInput('GBC-CHN/2026-27/0089'), '89');

  // Suffix validation rejects zero, empty, and non-numeric values
  assert.equal(validateNumericReceiptSuffix('').valid, false);
  assert.equal(validateNumericReceiptSuffix('0').valid, false);
  assert.equal(validateNumericReceiptSuffix('000').valid, false);
  assert.equal(validateNumericReceiptSuffix('A12').valid, false);
  const validNum = validateNumericReceiptSuffix('00142');
  assert.equal(validNum.valid, true);
  assert.equal(validNum.numericValue, '142');

  // Canonical full receipt builder & legacy suffix extraction
  const built = buildFullReceiptNumber('gbc-chn', '2026-11-16', '0142');
  assert.equal(built.valid, true);
  assert.equal(built.prefix, 'GBC-CHN/2026-27/');
  assert.equal(built.numericValue, '142');
  assert.equal(built.fullReceiptNumber, 'GBC-CHN/2026-27/142');
  assert.equal(built.normalizedKey, 'gbc-chn/2026-27/142');

  assert.equal(extractReceiptSuffixDigits('GBC-CHN/2026-27/0142'), '142');
  assert.equal(extractReceiptSuffixDigits('REC-0055'), '55');

  assert.equal(formatReceiptDisplay('GBC-CHN/2026-27/0142'), '142');
  assert.equal(formatReceiptDisplay('CHURCH/2023-24/7'), '7');
  assert.equal(formatReceiptDisplay('REC-0055'), '55');
  assert.equal(formatReceiptDisplay('CUSTOM-REF'), 'CUSTOM-REF');
  assert.equal(formatReceiptDisplay(''), '');

  assert.equal(matchesReceiptSearch('GBC-CHN/2026-27/0142', '142'), true);
  assert.equal(matchesReceiptSearch('GBC-CHN/2026-27/0142', 'gbc-chn/2026-27/0142'), true);
  assert.equal(matchesReceiptSearch('GBC-CHN/2026-27/0142', '999'), false);
});

test('Competition ranking logic: 1, 2, 2, 4 ties and active-only member filtering', () => {
  const donors = [
    { memberId: 'm1', memberName: 'Alice', totalAmount: 5000, isActive: true },
    { memberId: 'm2', memberName: 'Bob', totalAmount: 4000, isActive: false }, // Inactive member excluded
    { memberId: 'm3', memberName: 'Charlie', totalAmount: 3000, isActive: true },
    { memberId: 'm4', memberName: 'David', totalAmount: 3000, isActive: true }, // Tied with Charlie
    { memberId: 'm5', memberName: 'Eve', totalAmount: 1000, isActive: true },
  ];

  const ranked = calculateRankings(donors);
  assert.equal(ranked.length, 4);
  assert.equal(ranked.some((r) => r.memberId === 'm2'), false);

  // Rank 1: Alice (5000)
  assert.equal(ranked[0].memberId, 'm1');
  assert.equal(ranked[0].rank, 1);

  // Ranks 2 & 2: Charlie (3000) and David (3000)
  assert.equal(ranked[1].memberId, 'm3');
  assert.equal(ranked[1].rank, 2);
  assert.equal(ranked[2].memberId, 'm4');
  assert.equal(ranked[2].rank, 2);

  // Rank 4 (competition ranking jumps over 3): Eve (1000)
  assert.equal(ranked[3].memberId, 'm5');
  assert.equal(ranked[3].rank, 4);
});

test('Platform Admin and Accountant member status change rule enforcement', () => {
  // Case 1: Platform Admin -> ALLOWED
  const platformAdminActor = { isPlatformAdmin: true, churchRoles: [] };
  const res1 = validateMemberStatusChange(platformAdminActor, 'active', 'inactive', 'Moved away');
  assert.equal(res1.allowed, true);

  // Case 2: Accountant with valid reason -> ALLOWED
  const accountantActor = { isPlatformAdmin: false, churchRoles: ['accountant'] };
  const res2 = validateMemberStatusChange(accountantActor, 'active', 'inactive', 'Relocated to another city');
  assert.equal(res2.allowed, true);

  // Case 3: Collector -> REJECTED
  const collectorActor = { isPlatformAdmin: false, churchRoles: ['collector'] };
  const res3 = validateMemberStatusChange(collectorActor, 'active', 'inactive', 'Moved away');
  assert.equal(res3.allowed, false);
  assert.match(res3.error || '', /Platform Admins.*Accountants/i);

  // Case 4: Legacy churchRoles: ['admin'] without platform admin flag -> REJECTED
  const legacyActor = { isPlatformAdmin: false, churchRoles: ['admin'] };
  const res4 = validateMemberStatusChange(legacyActor, 'active', 'inactive', 'Moved away');
  assert.equal(res4.allowed, false);

  // Case 5: Missing reason -> REJECTED
  const res5 = validateMemberStatusChange(platformAdminActor, 'active', 'inactive', '');
  assert.equal(res5.allowed, false);
  assert.match(res5.error || '', /reason.*required/i);

  // Case 6: Same status -> REJECTED
  const res6 = validateMemberStatusChange(accountantActor, 'active', 'active', 'Already active');
  assert.equal(res6.allowed, false);
});

test('Role permission checks align with specifications', () => {
  // Platform Admins and Accountants can change member status; Collector and Member cannot
  assert.equal(checkRolePermission('platform_admin', 'change_member_status').allowed, true);
  assert.equal(checkRolePermission('accountant', 'change_member_status').allowed, true);
  assert.equal(checkRolePermission('collector', 'change_member_status').allowed, false);
  assert.equal(checkRolePermission('member', 'change_member_status').allowed, false);

  // Collector cannot create members
  assert.equal(checkRolePermission('collector', 'create_member').allowed, false);
  // Collector can edit member basic info, village, and gender, but cannot change status
  assert.equal(checkRolePermission('collector', 'edit_member_basic').allowed, true);
  assert.equal(checkRolePermission('collector', 'change_member_status').allowed, false);
  assert.equal(checkRolePermission('collector', 'edit_village_name').allowed, true);
  assert.equal(checkRolePermission('collector', 'edit_gender').allowed, true);
  // Collector cannot edit or cancel saved donations
  assert.equal(checkRolePermission('collector', 'edit_donation').allowed, false);
  assert.equal(checkRolePermission('collector', 'cancel_donation').allowed, false);
  assert.equal(checkRolePermission('collector', 'correct_receipt_number').allowed, false);
  // Collector cannot generate bulk financial reports
  assert.equal(checkRolePermission('collector', 'generate_bulk_reports').allowed, false);

  // Member can only view own donations
  assert.equal(checkRolePermission('member', 'view_all_church_donations').allowed, false);
  assert.equal(checkRolePermission('member', 'view_own_donations_only').allowed, true);
  assert.equal(checkRolePermission('member', 'edit_gender').allowed, true);

  // Church Administration Settings, church creation, and full staff management are strictly Platform Admin-only
  assert.equal(checkRolePermission('platform_admin', 'configure_church_settings').allowed, true);
  assert.equal(checkRolePermission('platform_admin', 'create_church').allowed, true);
  assert.equal(checkRolePermission('platform_admin', 'manage_staff_roles').allowed, true);
  assert.equal(checkRolePermission('accountant', 'configure_church_settings').allowed, false);
  assert.equal(checkRolePermission('accountant', 'create_church').allowed, false);
  assert.equal(checkRolePermission('accountant', 'manage_staff_roles').allowed, false);
  assert.equal(checkRolePermission('collector', 'configure_church_settings').allowed, false);
  assert.equal(checkRolePermission('member', 'configure_church_settings').allowed, false);
  assert.equal(checkRolePermission('none', 'configure_church_settings').allowed, false);
});

test('Gender validation preserves null vs prefer_not_to_say', () => {
  assert.equal(validateGender(null), null);
  assert.equal(validateGender(''), null);
  assert.equal(validateGender('male'), 'male');
  assert.equal(validateGender('Female'), 'female');
  assert.equal(validateGender('other'), 'other');
  assert.equal(validateGender('prefer_not_to_say'), 'prefer_not_to_say');
  assert.notEqual(validateGender('prefer_not_to_say'), null);
});

test('SMS templating produces required wording and 2 decimal currency', () => {
  const msg = formatSmsMessage({
    memberName: 'Joseph Daniel',
    churchName: 'Grace Bethel Church',
    amount: 1500,
    category: 'Tithe',
    donationDate: '2026-11-08',
    receiptNumber: 'CH-2026-00125',
  });
  assert.equal(
    msg,
    'Thank you, Joseph Daniel. Grace Bethel Church has recorded your donation of INR 1500.00 towards Tithe on 2026-11-08. Receipt: CH-2026-00125.'
  );
});

test('Excel cell formula injection sanitization', () => {
  assert.equal(sanitizeExcelCell('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(sanitizeExcelCell('+cmd|...'), "'+cmd|...");
  assert.equal(sanitizeExcelCell('-123'), "'-123");
  assert.equal(sanitizeExcelCell('@malicious'), "'@malicious");
  assert.equal(sanitizeExcelCell('Safe Text'), 'Safe Text');
  assert.equal(sanitizeExcelCell(500), 500);
});

test('Indian Rupee formatting includes INR symbol/code and two decimals', () => {
  const formatted = formatINR(12500.5);
  assert.ok(formatted.includes('12,500.50'));
});

test('Date of birth validation rejects missing, invalid format, future, or impossible dates', () => {
  assert.equal(validateDateOfBirth('').valid, false);
  assert.equal(validateDateOfBirth(null).valid, false);
  assert.equal(validateDateOfBirth('not-a-date').valid, false);
  assert.equal(validateDateOfBirth('2026-02-31').valid, false); // invalid calendar day

  // Future date check
  const future = new Date();
  future.setFullYear(future.getFullYear() + 1);
  const futureStr = future.toISOString().split('T')[0];
  assert.equal(validateDateOfBirth(futureStr).valid, false);
  assert.match(validateDateOfBirth(futureStr).error || '', /future/i);

  // Impossibly old date (> 150 years)
  assert.equal(validateDateOfBirth('1800-01-01').valid, false);

  // Valid date
  const valid = validateDateOfBirth('1990-05-15');
  assert.equal(valid.valid, true);
});

test('Indian mobile number validation rejects invalid numbers and strips +91/0 prefix', () => {
  assert.equal(normalizePhoneNumber('').valid, false);
  assert.equal(normalizePhoneNumber('123').valid, false); // too short
  assert.equal(normalizePhoneNumber('5876543210').valid, false); // must start with 6-9
  assert.equal(normalizePhoneNumber('9999999999').valid, false); // repeating digits rejected
  assert.equal(normalizePhoneNumber('+1 555 123 4567').valid, false); // non-Indian rejected
  assert.equal(normalizePhoneNumber('98765abc10').valid, false); // non-numeric rejected

  const res1 = normalizePhoneNumber('+91 98765 43210');
  assert.equal(res1.valid, true);
  assert.equal(res1.normalized, '9876543210');

  const res2 = normalizePhoneNumber('09876543210');
  assert.equal(res2.valid, true);
  assert.equal(res2.normalized, '9876543210');

  const res3 = normalizePhoneNumber('98401 23456');
  assert.equal(res3.valid, true);
  assert.equal(res3.normalized, '9840123456');
});

test('Onboarding profile validation allows draft with only church, but requires all fields for submit', () => {
  // Incomplete draft is valid
  const draftRes = validateOnboardingProfile({
    churchId: 'church-1',
    fullName: '',
    dateOfBirth: '',
    phone: '',
    gender: '',
    villageName: '',
    isDraft: true,
  });
  assert.equal(draftRes.valid, true);

  // Missing church even in draft is invalid
  const draftNoChurch = validateOnboardingProfile({
    churchId: '',
    fullName: '',
    dateOfBirth: '',
    phone: '',
    gender: '',
    villageName: '',
    isDraft: true,
  });
  assert.equal(draftNoChurch.valid, false);
  assert.ok(draftNoChurch.errors.churchId);

  // Full submission with missing fields is invalid
  const submitIncomplete = validateOnboardingProfile({
    churchId: 'church-1',
    fullName: '',
    dateOfBirth: '1995-10-12',
    phone: '+919876543210',
    gender: 'male',
    villageName: '',
    isDraft: false,
  });
  assert.equal(submitIncomplete.valid, false);
  assert.ok(submitIncomplete.errors.fullName);
  assert.ok(submitIncomplete.errors.villageName);

  // Complete submission is valid
  const submitComplete = validateOnboardingProfile({
    churchId: 'church-1',
    fullName: 'Peter Paul',
    dateOfBirth: '1992-04-20',
    phone: '+91 98401 23456',
    gender: 'male',
    villageName: 'Kallakurichi',
    isDraft: false,
  });
  assert.equal(submitComplete.valid, true);
  assert.equal(Object.keys(submitComplete.errors).length, 0);
});

test('Accountant side-by-side field resolution logic respects choices', () => {
  // Keeping existing
  assert.equal(
    resolveReviewedField('Original Name', 'Applicant Name', 'existing'),
    'Original Name'
  );
  // Using applicant
  assert.equal(
    resolveReviewedField('Original Name', 'Applicant Name', 'applicant'),
    'Applicant Name'
  );
  // Using custom override
  assert.equal(
    resolveReviewedField('Original Name', 'Applicant Name', 'custom', 'Custom Corrected Name'),
    'Custom Corrected Name'
  );
  // Fallback to existing if applicant is blank
  assert.equal(
    resolveReviewedField('Original Phone', '', 'applicant'),
    'Original Phone'
  );
});

test('Member profile self-update requires full name, 10-digit Indian mobile, and gender (no email change)', () => {
  // Missing all mandatory fields
  const emptyRes = validateMemberSelfProfileUpdate({
    fullName: '   ',
    contactPhone: '',
    gender: '',
  });
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.fullName);
  assert.ok(emptyRes.errors.contactPhone);
  assert.ok(emptyRes.errors.gender);

  // Missing gender only (must reject null/empty)
  const missingGender = validateMemberSelfProfileUpdate({
    fullName: 'David Paul',
    contactPhone: '9840123456',
    gender: '',
  });
  assert.equal(missingGender.valid, false);
  assert.ok(missingGender.errors.gender);

  // Invalid Indian phone numbers rejected (too short, wrong starting digit, repeating)
  assert.equal(
    validateMemberSelfProfileUpdate({
      fullName: 'David Paul',
      contactPhone: '123',
      gender: 'male',
    }).valid,
    false
  );
  assert.equal(
    validateMemberSelfProfileUpdate({
      fullName: 'David Paul',
      contactPhone: '5123456789',
      gender: 'male',
    }).valid,
    false
  );
  assert.equal(
    validateMemberSelfProfileUpdate({
      fullName: 'David Paul',
      contactPhone: '8888888888',
      gender: 'male',
    }).valid,
    false
  );

  // Valid update strips +91 and stores 10-digit Indian mobile number
  const validRes = validateMemberSelfProfileUpdate({
    fullName: '  David Paul  ',
    contactPhone: '+91 98401 23456',
    gender: 'prefer_not_to_say',
  });
  assert.equal(validRes.valid, true);
  assert.equal(Object.keys(validRes.errors).length, 0);
  assert.equal(validRes.normalized.fullName, 'David Paul');
  assert.equal(validRes.normalized.contactPhone, '9840123456');
  assert.equal(validRes.normalized.gender, 'prefer_not_to_say');
});

test('Add new church member requires full name, village/city name, and gender', () => {
  const emptyRes = validateNewChurchMember({
    fullName: '   ',
    villageName: '  ',
    gender: '',
  });
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.fullName);
  assert.ok(emptyRes.errors.villageName);
  assert.ok(emptyRes.errors.gender);

  const missingVillageAndGender = validateNewChurchMember({
    fullName: 'Mary Joseph',
    villageName: '',
    gender: null,
  });
  assert.equal(missingVillageAndGender.valid, false);
  assert.equal(missingVillageAndGender.errors.fullName, undefined);
  assert.ok(missingVillageAndGender.errors.villageName);
  assert.ok(missingVillageAndGender.errors.gender);

  const validMinimal = validateNewChurchMember({
    fullName: '  Mary Joseph  ',
    villageName: '  Tambaram  ',
    gender: 'female',
  });
  assert.equal(validMinimal.valid, true);
  assert.equal(Object.keys(validMinimal.errors).length, 0);
  assert.equal(validMinimal.normalized.fullName, 'Mary Joseph');
  assert.equal(validMinimal.normalized.villageName, 'Tambaram');
  assert.equal(validMinimal.normalized.gender, 'female');
  assert.equal(validMinimal.normalized.contactPhone, null);
  assert.equal(validMinimal.normalized.dateOfBirth, null);
});

test('Village / City suggestions deduplicate case-insensitively and allow adding new entries', () => {
  const list = buildVillageSuggestions([
    null,
    '',
    '  Tambaram  ',
    'tambaram',
    'Kallakurichi',
    'Guindy',
    '  Whitefield ',
    undefined,
  ]);
  assert.deepEqual(list, ['Guindy', 'Kallakurichi', 'Tambaram', 'Whitefield']);

  // Empty query shows full database list and cannot add blank entry
  const emptyQuery = filterVillageSuggestions(list, '');
  assert.deepEqual(emptyQuery.matches, ['Guindy', 'Kallakurichi', 'Tambaram', 'Whitefield']);
  assert.equal(emptyQuery.canAddNew, false);

  // Exact match (case-insensitive) disables duplicate "add new"
  const exactMatch = filterVillageSuggestions(list, 'tambaram');
  assert.deepEqual(exactMatch.matches, ['Tambaram']);
  assert.equal(exactMatch.canAddNew, false);

  // Partial or brand new query enables adding new entry
  const partialNew = filterVillageSuggestions(list, '  New Colony  ');
  assert.deepEqual(partialNew.matches, []);
  assert.equal(partialNew.canAddNew, true);
  assert.equal(partialNew.trimmedQuery, 'New Colony');
});

test('Accountant can assign and toggle Collector access while role precedence elevates promoted members', () => {
  assert.equal(checkRolePermission('accountant', 'assign_collector_role').allowed, true);
  assert.equal(checkRolePermission('platform_admin', 'assign_collector_role').allowed, true);
  assert.equal(checkRolePermission('collector', 'assign_collector_role').allowed, false);
  assert.equal(checkRolePermission('member', 'assign_collector_role').allowed, false);

  assert.deepEqual(getAssignableStaffRoles('accountant'), ['collector', 'analytics']);
  assert.deepEqual(getAssignableStaffRoles('platform_admin', true), ['collector', 'analytics', 'accountant']);
  assert.deepEqual(getAssignableStaffRoles('analytics'), []);
  assert.deepEqual(getAssignableStaffRoles('collector'), []);

  // Accountant can toggle collector and analytics status, NOT accountant status
  assert.equal(canManageStaffAssignmentStatus('accountant', 'collector'), true);
  assert.equal(canManageStaffAssignmentStatus('accountant', 'analytics'), true);
  assert.equal(canManageStaffAssignmentStatus('accountant', 'accountant'), false);
  assert.equal(canManageStaffAssignmentStatus('analytics', 'collector'), false);
  assert.equal(canManageStaffAssignmentStatus('analytics', 'analytics'), false);
  assert.equal(canManageStaffAssignmentStatus('platform_admin', 'accountant', true), true);
  assert.equal(canManageStaffAssignmentStatus('platform_admin', 'analytics', true), true);
  assert.equal(canManageStaffAssignmentStatus('platform_admin', 'collector', true), true);

  // When a church member is also assigned Analytics or Collector, highest role resolves cleanly
  assert.equal(getHighestChurchRole(['member', 'collector']), 'collector');
  assert.equal(getHighestChurchRole(['member', 'collector', 'analytics']), 'analytics');
  assert.equal(getHighestChurchRole(['collector', 'analytics', 'accountant', 'member']), 'accountant');
  assert.equal(getHighestChurchRole(['member']), 'member');
  assert.equal(getHighestChurchRole([]), 'none');
});

import {
  buildMemberPortalUrl,
  buildMemberShareWhatsAppUrl,
  normalizeChurchSlugInput,
  suggestChurchSlug,
  validateChurchSlug,
  normalizeRootDomain,
  resolveRootDomainFromHost,
  extractChurchSubdomainFromHost,
  buildChurchSubdomainUrl,
  buildChurchHostLabel,
  getRootDomainSuffix,
  buildRootAppUrl,
  buildChurchMemberPrefix,
  computeNextChurchMemberNumber,
  normalizeChurchCodeInput,
  validateChurchCode,
  validateNewChurchInput,
  sanitizeMemberSearchQuery,
  buildMemberSearchOrFilter,
  DEFAULT_ANDROID_SMS_GATEWAY_URL,
  validateAndroidSmsGatewayUrl,
  formatPhoneForSmsGateway,
  buildAndroidSmsGatewayPayload,
} from './domain-logic';

test('All church staff including Collector can manage single-use member share links; Member cannot', () => {
  assert.equal(checkRolePermission('platform_admin', 'manage_member_share_links').allowed, true);
  assert.equal(checkRolePermission('accountant', 'manage_member_share_links').allowed, true);
  assert.equal(checkRolePermission('collector', 'manage_member_share_links').allowed, true);
  assert.equal(checkRolePermission('member', 'manage_member_share_links').allowed, false);
  assert.equal(checkRolePermission('none', 'manage_member_share_links').allowed, false);
});

test('Member portal URL and WhatsApp link builder behave consistently (root & church-subdomain scoped)', () => {
  const url = buildMemberPortalUrl('https://example.com/', 'abc123token');
  assert.equal(url, 'https://example.com/member-portal?token=abc123token');

  const scopedUrl = buildMemberPortalUrl('https://example.com/', 'abc123token', 'Grace Bethel');
  assert.equal(scopedUrl, 'https://grace-bethel.example.com/member-portal?token=abc123token');

  const scopedFromSubdomain = buildMemberPortalUrl(
    'https://bethel.example.com/members',
    'tok 99',
    'grace-bethel'
  );
  assert.equal(scopedFromSubdomain, 'https://grace-bethel.example.com/member-portal?token=tok%2099');

  const waWithPhone = buildMemberShareWhatsAppUrl({
    phone: '9840012345',
    memberName: 'Mary Joseph',
    churchName: 'Grace Bethel Church',
    portalUrl: scopedUrl,
  });
  assert.match(waWithPhone, /^https:\/\/wa\.me\/919840012345\?text=/);
  assert.match(decodeURIComponent(waWithPhone), /single-use/i);
  assert.match(decodeURIComponent(waWithPhone), /https:\/\/grace-bethel\.example\.com\/member-portal/);

  const waNoPhone = buildMemberShareWhatsAppUrl({
    phone: null,
    memberName: 'Mary Joseph',
    churchName: 'Grace Bethel Church',
    portalUrl: url,
  });
  assert.match(waNoPhone, /^https:\/\/wa\.me\/\?text=/);
});

test('Church subdomain normalization, DNS validation, host parsing, and subdomain URL generation work accurately', () => {
  assert.equal(normalizeChurchSlugInput('  Grace Bethel -- Chennai '), 'grace-bethel-chennai-');
  assert.equal(suggestChurchSlug('  Grace Bethel, Chennai! '), 'grace-bethel-chennai');
  assert.equal(suggestChurchSlug('GBC_CHN'), 'gbc-chn');

  const validSlug = validateChurchSlug('grace-bethel');
  assert.equal(validSlug.valid, true);
  assert.equal(validSlug.normalized, 'grace-bethel');

  // DNS label max 63 characters
  assert.equal(validateChurchSlug('a'.repeat(63)).valid, true);
  assert.equal(normalizeChurchSlugInput('a'.repeat(70)).length, 63);
  assert.equal(validateChurchSlug('a').valid, false);

  // Reserved routes & reserved DNS subdomain labels must be rejected
  for (const reserved of ['www', 'app', 'admin', 'cdn', 'mail', 'portal', 'dashboard', 'member-portal', 'login', 'auth', 'church-management-system']) {
    assert.equal(validateChurchSlug(reserved).valid, false, `Expected "${reserved}" to be reserved`);
  }

  // Root domain normalization & resolution
  assert.equal(normalizeRootDomain('https://www.example.com/login'), 'example.com');
  assert.equal(resolveRootDomainFromHost('https://grace-bethel.example.com/'), 'example.com');
  assert.equal(resolveRootDomainFromHost('https://grace-bethel.church.co.in/'), 'church.co.in');
  assert.equal(resolveRootDomainFromHost('https://my-app.pages.dev/'), 'my-app.pages.dev');
  assert.equal(resolveRootDomainFromHost('https://grace-bethel.my-app.pages.dev/'), 'my-app.pages.dev');
  assert.equal(
    resolveRootDomainFromHost('https://church-management-system.mehulkatara.workers.dev/'),
    'mehulkatara.workers.dev'
  );
  assert.equal(
    resolveRootDomainFromHost('https://cni-lusadiya.mehulkatara.workers.dev/'),
    'mehulkatara.workers.dev'
  );
  assert.equal(resolveRootDomainFromHost('http://bethel.localhost:3000/'), 'localhost');

  // Subdomain extraction rejects root, www, reserved main workers host, multi-level sub-subdomains, IPs, and reserved names
  assert.equal(extractChurchSubdomainFromHost('https://grace-bethel.example.com/'), 'grace-bethel');
  assert.equal(extractChurchSubdomainFromHost('https://Grace-Bethel.example.com/login'), 'grace-bethel');
  assert.equal(extractChurchSubdomainFromHost('https://example.com/grace-bethel'), null);
  assert.equal(extractChurchSubdomainFromHost('https://www.example.com/'), null);
  assert.equal(extractChurchSubdomainFromHost('https://app.example.com/'), null);
  assert.equal(extractChurchSubdomainFromHost('https://a.b.example.com/'), null);
  assert.equal(extractChurchSubdomainFromHost('https://127.0.0.1:3000/'), null);
  assert.equal(extractChurchSubdomainFromHost('https://my-app.pages.dev/'), null);
  assert.equal(extractChurchSubdomainFromHost('https://church-management-system.mehulkatara.workers.dev/'), null);
  assert.equal(extractChurchSubdomainFromHost('https://cni-lusadiya.mehulkatara.workers.dev/'), 'cni-lusadiya');
  assert.equal(extractChurchSubdomainFromHost('https://bethel.my-app.pages.dev/'), 'bethel');
  assert.equal(extractChurchSubdomainFromHost('http://bethel.localhost:3000/'), 'bethel');
  assert.equal(
    extractChurchSubdomainFromHost('https://bethel.portal.custom.org/', 'portal.custom.org'),
    'bethel'
  );

  // Subdomain URL, host label, suffix, member portal URL, and root app URL builders
  assert.equal(
    buildChurchSubdomainUrl('https://example.com/', 'Grace Bethel'),
    'https://grace-bethel.example.com'
  );
  assert.equal(
    buildChurchSubdomainUrl('https://church-management-system.mehulkatara.workers.dev/', 'cni-lusadiya'),
    'https://cni-lusadiya.mehulkatara.workers.dev'
  );
  assert.equal(
    buildChurchSubdomainUrl('https://cni-lusadiya.mehulkatara.workers.dev/', 'grace-bethel'),
    'https://grace-bethel.mehulkatara.workers.dev'
  );
  assert.equal(
    buildChurchSubdomainUrl('https://bethel.example.com/donations', 'Grace Bethel'),
    'https://grace-bethel.example.com'
  );
  assert.equal(
    buildChurchSubdomainUrl('http://localhost:3000/', 'bethel'),
    'http://bethel.localhost:3000'
  );
  assert.equal(
    buildChurchSubdomainUrl('https://127.0.0.1:3000/', 'bethel', 'example.com'),
    'https://bethel.example.com:3000'
  );
  assert.equal(buildChurchHostLabel('https://example.com/', 'Grace Bethel'), 'grace-bethel.example.com');
  assert.equal(
    buildChurchHostLabel('https://church-management-system.mehulkatara.workers.dev/', 'cni-lusadiya'),
    'cni-lusadiya.mehulkatara.workers.dev'
  );
  assert.equal(getRootDomainSuffix('https://bethel.example.com/'), '.example.com');
  assert.equal(
    getRootDomainSuffix('https://church-management-system.mehulkatara.workers.dev/'),
    '.mehulkatara.workers.dev'
  );
  assert.equal(buildRootAppUrl('https://bethel.example.com/login'), 'https://example.com/');
  assert.equal(
    buildRootAppUrl('https://cni-lusadiya.mehulkatara.workers.dev/'),
    'https://church-management-system.mehulkatara.workers.dev/'
  );
  assert.equal(
    buildRootAppUrl('https://church-management-system.mehulkatara.workers.dev/'),
    'https://church-management-system.mehulkatara.workers.dev/'
  );
  assert.equal(buildRootAppUrl('http://bethel.localhost:3000/'), 'http://localhost:3000/');
  assert.equal(
    buildMemberPortalUrl('https://church-management-system.mehulkatara.workers.dev/', 'tok123', 'cni-lusadiya'),
    'https://cni-lusadiya.mehulkatara.workers.dev/member-portal?token=tok123'
  );
});

test('Church-code-prefixed new member IDs start at 1, use uppercase prefix, preserve legacy M-0001, and expand cleanly', () => {
  assert.equal(buildChurchMemberPrefix(' abc '), 'ABC-');
  assert.equal(computeNextChurchMemberNumber('abc', []), 'ABC-1');
  assert.equal(
    computeNextChurchMemberNumber('abc', ['M-0001', 'M-0002', 'M-0004']),
    'ABC-1'
  );
  assert.equal(
    computeNextChurchMemberNumber('abc', ['M-0001', 'ABC-1', 'abc-2']),
    'ABC-3'
  );
  assert.equal(
    computeNextChurchMemberNumber('GBC-CHN', ['M-0001', 'GBC-CHN-1']),
    'GBC-CHN-2'
  );
  assert.equal(
    computeNextChurchMemberNumber('M', ['M-0001', 'M-0002']),
    'M-1'
  );
  assert.equal(
    computeNextChurchMemberNumber('abc', ['ABC-9999']),
    'ABC-10000'
  );
});

test('New church creation requires all fields and restricts church code to A-Z, 0-9, and single inner hyphens', () => {
  assert.equal(normalizeChurchCodeInput(' gbc@chn! 01 '), 'GBCCHN01');
  assert.equal(normalizeChurchCodeInput('--gbc--chn_1'), 'GBC-CHN1');
  assert.equal(normalizeChurchCodeInput('gbc-'), 'GBC-');

  assert.equal(validateChurchCode('GBC-CHN').valid, true);
  assert.equal(validateChurchCode('AB').valid, true);
  assert.equal(validateChurchCode('A').valid, false);
  assert.equal(validateChurchCode('GBC_CHN').valid, false);
  assert.equal(validateChurchCode('GBC CHN').valid, false);
  assert.equal(validateChurchCode('-GBC').valid, false);
  assert.equal(validateChurchCode('GBC-').valid, false);
  assert.equal(validateChurchCode('GBC--CHN').valid, false);
  assert.equal(validateChurchCode('ABCDEFGHIJKLMNOPQRSTU').valid, false); // 21 chars

  const invalidAll = validateNewChurchInput({
    name: '   ',
    code: 'a!',
    slug: 'login',
    address: '',
    phone: '12345',
    email: 'not-an-email',
  });
  assert.equal(invalidAll.valid, false);
  assert.ok(invalidAll.errors.name);
  assert.ok(invalidAll.errors.code);
  assert.ok(invalidAll.errors.slug);
  assert.ok(invalidAll.errors.address);
  assert.ok(invalidAll.errors.phone);
  assert.ok(invalidAll.errors.email);

  const validChurch = validateNewChurchInput({
    name: '  Grace Bethel Church  ',
    code: 'gbc-chn',
    slug: 'grace-bethel',
    address: '  45 Anna Salai, Chennai  ',
    phone: '+91 98400 12345',
    email: '  Office@GraceBethel.ORG ',
  });
  assert.equal(validChurch.valid, true);
  assert.deepEqual(validChurch.normalized, {
    name: 'Grace Bethel Church',
    code: 'GBC-CHN',
    slug: 'grace-bethel',
    address: '45 Anna Salai, Chennai',
    phone: '9840012345',
    email: 'office@gracebethel.org',
  });
});

test('Live member search query sanitization and PostgREST OR filter handle blank, special characters, and codes safely', () => {
  assert.equal(sanitizeMemberSearchQuery('   '), '');
  assert.equal(sanitizeMemberSearchQuery(null), '');
  assert.equal(sanitizeMemberSearchQuery('  Mary, (Jane)  '), 'Mary Jane');
  assert.equal(sanitizeMemberSearchQuery('100%_test\\path'), '100\\%\\_test\\\\path');

  assert.equal(buildMemberSearchOrFilter('   '), null);
  assert.equal(
    buildMemberSearchOrFilter('ABC-12'),
    'full_name.ilike.%ABC-12%,member_number.ilike.%ABC-12%,village_name.ilike.%ABC-12%'
  );
  assert.equal(
    buildMemberSearchOrFilter('Mary, (Nellore)'),
    'full_name.ilike.%Mary Nellore%,member_number.ilike.%Mary Nellore%,village_name.ilike.%Mary Nellore%'
  );
});

test('Android SMS Gateway URL validation, E.164 phone formatting, and POST /messages payload builder work cleanly', () => {
  const def = validateAndroidSmsGatewayUrl('');
  assert.equal(def.valid, true);
  assert.equal(def.normalized, DEFAULT_ANDROID_SMS_GATEWAY_URL);

  const validCustom = validateAndroidSmsGatewayUrl('https://api.sms-gate.app/3rdparty/v1/');
  assert.equal(validCustom.valid, true);
  assert.equal(validCustom.normalized, 'https://api.sms-gate.app/3rdparty/v1');

  assert.equal(validateAndroidSmsGatewayUrl('http://api.sms-gate.app/3rdparty/v1').valid, false);
  assert.equal(validateAndroidSmsGatewayUrl('https://192.168.1.50:8080').valid, false);
  assert.equal(validateAndroidSmsGatewayUrl('https://localhost:8080').valid, false);
  assert.equal(validateAndroidSmsGatewayUrl('https://127.0.0.1:8080').valid, false);

  assert.equal(formatPhoneForSmsGateway('9840012345'), '+919840012345');
  assert.equal(formatPhoneForSmsGateway('098400 12345'), '+919840012345');
  assert.equal(formatPhoneForSmsGateway('+91 98400-12345'), '+919840012345');
  assert.equal(formatPhoneForSmsGateway('123'), null);

  const payload = buildAndroidSmsGatewayPayload({
    phone: '+919840012345',
    text: 'Receipt test',
    messageId: 'job-123',
    deviceId: 'dev-xyz',
    simNumber: 2,
  });
  assert.deepEqual(payload, {
    id: 'job-123',
    textMessage: { text: 'Receipt test' },
    phoneNumbers: ['+919840012345'],
    withDeliveryReport: true,
    deviceId: 'dev-xyz',
    simNumber: 2,
  });

  const minimalPayload = buildAndroidSmsGatewayPayload({
    phone: '+919840012345',
    text: 'Receipt test',
  });
  assert.deepEqual(minimalPayload, {
    textMessage: { text: 'Receipt test' },
    phoneNumbers: ['+919840012345'],
    withDeliveryReport: true,
  });
});

import {
  formatCompactINR,
  computeCurrentMonthSummary,
  buildMonthlyFyTrend,
  buildCategoryBreakdown,
} from './domain-logic';

test('Dashboard analytics helpers compute current month summary, Apr-Mar FY trend, and category shares accurately', () => {
  assert.equal(formatCompactINR(0), '₹0');
  assert.equal(formatCompactINR(850), '₹850');
  assert.equal(formatCompactINR(12500), '₹12.5k');
  assert.equal(formatCompactINR(180000), '₹1.8L');
  assert.equal(formatCompactINR(25000000), '₹2.5Cr');

  const sampleDonations = [
    {
      donation_date: '2026-04-05',
      amount: 2000,
      deleted_at: null,
      category: { name: 'Tithe' },
    },
    {
      donation_date: '2026-11-10',
      amount: 1500.5,
      deleted_at: null,
      category: { name: 'Tithe' },
    },
    {
      donation_date: '2026-11-21',
      amount: 500,
      deleted_at: null,
      category: { name: 'Building Fund' },
    },
    {
      donation_date: '2026-11-22',
      amount: 9999,
      deleted_at: '2026-11-22T10:00:00Z', // soft-deleted must be excluded
      category: { name: 'Cancelled' },
    },
    {
      donation_date: '2027-02-14',
      amount: 1000,
      deleted_at: null,
      category: { name: 'Missionary' },
    },
  ];

  // Current month (Nov 2026) excludes deleted and other months
  const monthSummary = computeCurrentMonthSummary(sampleDonations, '2026-11-22');
  assert.equal(monthSummary.monthKey, '2026-11');
  assert.equal(monthSummary.monthLabel, 'Nov 2026');
  assert.equal(monthSummary.totalAmount, 2000.5);
  assert.equal(monthSummary.receiptCount, 2);

  // 12-month Financial Year trend runs Apr 2026 -> Mar 2027 and flags current month
  const trend = buildMonthlyFyTrend(sampleDonations, 2026, '2026-11-22');
  assert.equal(trend.length, 12);
  assert.equal(trend[0].monthKey, '2026-04');
  assert.equal(trend[0].shortLabel, 'Apr');
  assert.equal(trend[0].totalAmount, 2000);
  assert.equal(trend[0].receiptCount, 1);

  assert.equal(trend[7].monthKey, '2026-11');
  assert.equal(trend[7].isCurrentMonth, true);
  assert.equal(trend[7].totalAmount, 2000.5);
  assert.equal(trend[7].receiptCount, 2);

  assert.equal(trend[10].monthKey, '2027-02');
  assert.equal(trend[10].totalAmount, 1000);
  assert.equal(trend[11].monthKey, '2027-03');
  assert.equal(trend[11].totalAmount, 0);

  // Category breakdown ranks descending and excludes deleted rows
  const categories = buildCategoryBreakdown(sampleDonations);
  assert.equal(categories.length, 3);
  assert.deepEqual(categories[0], {
    categoryName: 'Tithe',
    totalAmount: 3500.5,
    receiptCount: 2,
    percentage: 70,
  });
  assert.deepEqual(categories[1], {
    categoryName: 'Missionary',
    totalAmount: 1000,
    receiptCount: 1,
    percentage: 20,
  });
  assert.deepEqual(categories[2], {
    categoryName: 'Building Fund',
    totalAmount: 500,
    receiptCount: 1,
    percentage: 10,
  });
});

import {
  validateExpenseInput,
  computeExpenseCurrentMonthSummary,
  buildMonthlyExpenseFyTrend,
  buildExpenseCategoryBreakdown,
  buildMonthlyCashFlowTrend,
} from './domain-logic';

test('validateExpenseInput enforces positive amount, required fields, and sanitizes optional fields', () => {
  assert.equal(
    validateExpenseInput({
      amount: 0,
      expenseDate: '2026-11-10',
      categoryId: 'cat-1',
      paidFromAccountId: 'acc-1',
      paymentMethod: 'Cash',
      payeeName: 'EB Office',
    }).valid,
    false
  );

  assert.equal(
    validateExpenseInput({
      amount: 1200,
      expenseDate: '2026-11-10',
      categoryId: 'cat-1',
      paidFromAccountId: 'acc-1',
      paymentMethod: 'Cash',
      payeeName: '   ',
    }).valid,
    false
  );

  assert.equal(
    validateExpenseInput({
      amount: 1200,
      expenseDate: '2026-11-10',
      categoryId: '',
      paidFromAccountId: 'acc-1',
      paymentMethod: 'UPI',
      payeeName: 'TNEB',
    }).valid,
    false
  );

  const validRes = validateExpenseInput({
    amount: '2450.5',
    expenseDate: '2026-11-10',
    categoryId: 'cat-1',
    paidFromAccountId: 'acc-1',
    paymentMethod: 'Bank Transfer',
    payeeName: '  Tamil Nadu Electricity Board  ',
    billReference: '  INV-2026-99  ',
    notes: '   ',
  });

  assert.equal(validRes.valid, true);
  assert.deepEqual(validRes.sanitized, {
    amount: 2450.5,
    expenseDate: '2026-11-10',
    categoryId: 'cat-1',
    paidFromAccountId: 'acc-1',
    paymentMethod: 'Bank Transfer',
    payeeName: 'Tamil Nadu Electricity Board',
    billReference: 'INV-2026-99',
    notes: null,
  });
});

test('Expense analytics and net cash-flow helpers exclude cancelled entries and compute church-scoped totals accurately', () => {
  const sampleDonations = [
    {
      donation_date: '2026-04-05',
      amount: 5000,
      deleted_at: null,
      category: { name: 'Tithe' },
    },
    {
      donation_date: '2026-11-15',
      amount: 3200,
      deleted_at: null,
      category: { name: 'Offering' },
    },
  ];

  const sampleExpenses = [
    {
      expense_date: '2026-04-12',
      amount: 1500,
      deleted_at: null,
      category: { name: 'Utilities' },
    },
    {
      expense_date: '2026-11-08',
      amount: 4000,
      deleted_at: null,
      category: { name: 'Staff Salaries' },
    },
    {
      expense_date: '2026-11-19',
      amount: 1000,
      deleted_at: null,
      category: { name: 'Utilities' },
    },
    {
      expense_date: '2026-11-22',
      amount: 7500,
      deleted_at: '2026-11-22T09:00:00Z', // cancelled must be excluded
      category: { name: 'Cancelled Vendor Bill' },
    },
  ];

  const monthExp = computeExpenseCurrentMonthSummary(sampleExpenses, '2026-11-22');
  assert.equal(monthExp.monthKey, '2026-11');
  assert.equal(monthExp.totalAmount, 5000);
  assert.equal(monthExp.entryCount, 2);

  const expTrend = buildMonthlyExpenseFyTrend(sampleExpenses, 2026, '2026-11-22');
  assert.equal(expTrend.length, 12);
  assert.equal(expTrend[0].totalAmount, 1500);
  assert.equal(expTrend[7].totalAmount, 5000);
  assert.equal(expTrend[7].isCurrentMonth, true);

  const expBreakdown = buildExpenseCategoryBreakdown(sampleExpenses);
  assert.equal(expBreakdown.length, 2);
  assert.deepEqual(expBreakdown[0], {
    categoryName: 'Staff Salaries',
    totalAmount: 4000,
    entryCount: 1,
    percentage: 61.5,
  });
  assert.deepEqual(expBreakdown[1], {
    categoryName: 'Utilities',
    totalAmount: 2500,
    entryCount: 2,
    percentage: 38.5,
  });

  const cashFlow = buildMonthlyCashFlowTrend(sampleDonations, sampleExpenses, 2026, '2026-11-22');
  assert.equal(cashFlow[0].collectionsAmount, 5000);
  assert.equal(cashFlow[0].expensesAmount, 1500);
  assert.equal(cashFlow[0].netAmount, 3500);

  assert.equal(cashFlow[7].collectionsAmount, 3200);
  assert.equal(cashFlow[7].expensesAmount, 5000);
  assert.equal(cashFlow[7].netAmount, -1800);
  assert.equal(cashFlow[7].isCurrentMonth, true);
});

test('Receiving account validation normalizes cash/bank fields and detects duplicate names', () => {
  const existing = [
    { id: 'acc-1', account_name: 'Church General Cash' },
    { id: 'acc-2', account_name: 'SBI Main Account' },
  ];

  // Blank / whitespace-only rejected
  const blankRes = validateReceivingAccountInput({
    accountName: '   ',
    accountType: 'cash',
    existingAccounts: existing,
  });
  assert.equal(blankRes.valid, false);

  // Case-insensitive duplicate rejected on create
  const dupRes = validateReceivingAccountInput({
    accountName: '  sbi main account ',
    accountType: 'bank',
    existingAccounts: existing,
  });
  assert.equal(dupRes.valid, false);
  assert.match(dupRes.error || '', /already exists/i);

  // Editing same account allows keeping its own name
  const editSame = validateReceivingAccountInput({
    accountName: 'SBI Main Account',
    accountType: 'bank',
    bankName: 'State Bank of India',
    accountNumberMask: '   ',
    existingAccounts: existing,
    editingAccountId: 'acc-2',
  });
  assert.equal(editSame.valid, true);
  assert.equal(editSame.normalized.bank_name, 'State Bank of India');
  assert.equal(editSame.normalized.account_number_mask, null);

  // Switching to cash clears bank fields cleanly
  const cashSwitch = validateReceivingAccountInput({
    accountName: 'Offering Box 2',
    accountType: 'cash',
    bankName: 'Should Clear',
    accountNumberMask: '1234',
    existingAccounts: existing,
  });
  assert.equal(cashSwitch.valid, true);
  assert.equal(cashSwitch.normalized.bank_name, null);
  assert.equal(cashSwitch.normalized.account_number_mask, null);
});

test('Supabase error extractor formats PostgrestError plain objects and RLS/JWT codes cleanly', () => {
  const rlsErr = {
    code: '42501',
    message: 'new row violates row-level security policy for table "receiving_accounts"',
  };
  assert.match(
    extractSupabaseErrorMessage(rlsErr, 'Fallback'),
    /Permission denied by database security policy/i
  );

  const customPgErr = {
    code: 'P0001',
    message: 'Account name is required.',
    hint: 'Provide a non-empty name',
  };
  assert.equal(
    extractSupabaseErrorMessage(customPgErr, 'Fallback'),
    'Account name is required. (Provide a non-empty name)'
  );

  assert.equal(extractSupabaseErrorMessage(new Error('Network down'), 'Fallback'), 'Network down');
  assert.equal(extractSupabaseErrorMessage(null, 'Fallback message'), 'Fallback message');
});

test('Only Platform Admin can switch active churches; all other roles are blocked', () => {
  assert.equal(canSwitchActiveChurch('platform_admin', true), true);
  assert.equal(canSwitchActiveChurch('platform_admin', false), true);
  assert.equal(canSwitchActiveChurch('accountant', true), true);

  assert.equal(canSwitchActiveChurch('accountant', false), false);
  assert.equal(canSwitchActiveChurch('collector', false), false);
  assert.equal(canSwitchActiveChurch('member', false), false);
  assert.equal(canSwitchActiveChurch('none', false), false);
});

test('mergeFinancialYearOptions discovers older/newer years from record dates and fills contiguous range newest-first', () => {
  const options = mergeFinancialYearOptions(
    5,
    ['2019-06-15', '2023-24', '2027-05-10', null, 'invalid'],
    new Date('2026-11-28T00:00:00Z')
  );

  const codes = options.map((o) => o.fyCode);
  assert.equal(codes[0], '2027-28');
  assert.ok(codes.includes('2026-27'));
  assert.ok(codes.includes('2025-26'));
  assert.ok(codes.includes('2024-25'));
  assert.ok(codes.includes('2023-24'));
  assert.ok(codes.includes('2022-23'));
  assert.ok(codes.includes('2021-22'));
  assert.ok(codes.includes('2020-21'));
  assert.equal(codes[codes.length - 1], '2019-20');
  assert.equal(new Set(codes).size, codes.length);
});

test('buildDynamicFinancialYearOptions omits empty gap years and includes only DB data FYs plus current FY', () => {
  const refDate = new Date('2026-11-29T00:00:00Z');
  const options = buildDynamicFinancialYearOptions(
    ['2021-07-10', '2024-02-15', '2024-05-01', null, ''],
    { referenceDate: refDate }
  );

  // 2021-07-10 -> FY 2021-22, 2024-02-15 -> FY 2023-24, 2024-05-01 -> FY 2024-25, plus current FY 2026-27
  // Note: 2025-26 and 2022-23 have NO data and must NOT be injected!
  assert.deepEqual(
    options.map((o) => o.fyCode),
    ['2026-27', '2024-25', '2023-24', '2021-22']
  );

  // Empty DB returns only current FY
  const emptyOptions = buildDynamicFinancialYearOptions([], { referenceDate: refDate });
  assert.deepEqual(
    emptyOptions.map((o) => o.fyCode),
    ['2026-27']
  );
});

test('resolveDefaultFinancialYear and resolveActiveFinancialYearSelection pick current FY if populated, else latest FY with data', () => {
  const refDate = new Date('2026-11-29T00:00:00Z');

  // Case 1: Current FY (2026-27) is empty, latest DB data is 2024-25
  const pastDataInputs = ['2021-07-10', '2024-05-01'];
  const pastOptions = buildDynamicFinancialYearOptions(pastDataInputs, { referenceDate: refDate });
  const defaultWhenCurrentEmpty = resolveDefaultFinancialYear(pastOptions, pastDataInputs, refDate);
  assert.equal(defaultWhenCurrentEmpty.fyCode, '2024-25');

  // Case 2: Current FY (2026-27) also has records
  const activeInputs = ['2021-07-10', '2026-08-12'];
  const activeOptions = buildDynamicFinancialYearOptions(activeInputs, { referenceDate: refDate });
  const defaultWhenCurrentPopulated = resolveDefaultFinancialYear(
    activeOptions,
    activeInputs,
    refDate
  );
  assert.equal(defaultWhenCurrentPopulated.fyCode, '2026-27');

  // Case 3: User explicitly chose 2026-27 -> stays on 2026-27 even if empty;
  // if user had selected a cancelled-only FY that disappears when toggled off -> snaps back to default
  assert.equal(
    resolveActiveFinancialYearSelection({
      currentSelection: '2026-27',
      hasUserSelected: true,
      fyOptions: pastOptions,
      discoveredFyInputs: pastDataInputs,
      referenceDate: refDate,
    }),
    '2026-27'
  );
  assert.equal(
    resolveActiveFinancialYearSelection({
      currentSelection: '2022-23',
      hasUserSelected: true,
      fyOptions: pastOptions,
      discoveredFyInputs: pastDataInputs,
      referenceDate: refDate,
    }),
    '2024-25'
  );
});

test('splitIntoGraphemeClusters keeps Gujarati vowel signs and conjuncts intact', () => {
  const clusters = splitIntoGraphemeClusters('ગુજરાતી');
  assert.deepEqual(clusters, ['ગુ', 'જ', 'રા', 'તી']);
});

test('fetchAllPages iterates past 1000-row limits until final short page', async () => {
  const dataset = Array.from({ length: 2350 }, (_, idx) => ({ id: idx + 1 }));
  const calls: Array<{ from: number; to: number }> = [];

  const result = await fetchAllPages(async (from, to) => {
    calls.push({ from, to });
    return { data: dataset.slice(from, to + 1), error: null };
  }, 1000);

  assert.equal(result.length, 2350);
  assert.equal(result[0].id, 1);
  assert.equal(result[2349].id, 2350);
  assert.deepEqual(calls, [
    { from: 0, to: 999 },
    { from: 1000, to: 1999 },
    { from: 2000, to: 2999 },
  ]);
});

test('computeYearOverYearDelta handles growth, decline, zero baseline, and negative prior net balance', () => {
  const growth = computeYearOverYearDelta(12500, 10000);
  assert.equal(growth.difference, 2500);
  assert.equal(growth.percentageChange, 25);

  const decline = computeYearOverYearDelta(7500, 10000);
  assert.equal(decline.difference, -2500);
  assert.equal(decline.percentageChange, -25);

  const zeroBase = computeYearOverYearDelta(5000, 0);
  assert.equal(zeroBase.difference, 5000);
  assert.equal(zeroBase.percentageChange, null);

  const negativeBase = computeYearOverYearDelta(500, -1000);
  assert.equal(negativeBase.difference, 1500);
  assert.equal(negativeBase.percentageChange, 150);
});

test('Dashboard comparison builders pair Apr-Mar months between selected FY and previous FY accurately', () => {
  const currDonations = [
    { donation_date: '2026-04-05T10:00:00Z', amount: 1500, deleted_at: null },
    { donation_date: '2027-01-20', amount: 2400, deleted_at: null },
    { donation_date: '2027-01-25', amount: 9999, deleted_at: '2027-01-26T00:00:00Z' },
  ];
  const prevDonations = [
    { donation_date: '2025-04-12', amount: 1000, deleted_at: null },
    { donation_date: '2026-01-15', amount: 3000, deleted_at: null },
  ];

  const donComp = buildMonthlyDonationComparison(
    currDonations,
    prevDonations,
    2026,
    '2026-11-28'
  );
  assert.equal(donComp.length, 12);
  // April (index 0): 2026-04 vs 2025-04
  assert.equal(donComp[0].shortLabel, 'Apr');
  assert.equal(donComp[0].currentFullLabel, 'Apr 2026');
  assert.equal(donComp[0].previousFullLabel, 'Apr 2025');
  assert.equal(donComp[0].currentAmount, 1500);
  assert.equal(donComp[0].previousAmount, 1000);
  assert.equal(donComp[0].percentageChange, 50);

  // January (index 9): 2027-01 vs 2026-01
  assert.equal(donComp[9].shortLabel, 'Jan');
  assert.equal(donComp[9].currentFullLabel, 'Jan 2027');
  assert.equal(donComp[9].previousFullLabel, 'Jan 2026');
  assert.equal(donComp[9].currentAmount, 2400);
  assert.equal(donComp[9].previousAmount, 3000);
  assert.equal(donComp[9].percentageChange, -20);

  const currExpenses = [{ expense_date: '2026-04-18', amount: 800, deleted_at: null }];
  const prevExpenses = [{ expense_date: '2025-04-10', amount: 500, deleted_at: null }];

  const expComp = buildMonthlyExpenseComparison(
    currExpenses,
    prevExpenses,
    2026,
    '2026-11-28'
  );
  assert.equal(expComp[0].currentAmount, 800);
  assert.equal(expComp[0].previousAmount, 500);
  assert.equal(expComp[0].percentageChange, 60);

  const cfComp = buildMonthlyCashFlowComparison(
    currDonations,
    currExpenses,
    prevDonations,
    prevExpenses,
    2026,
    '2026-11-28'
  );
  assert.equal(cfComp[0].collectionsAmount, 1500);
  assert.equal(cfComp[0].expensesAmount, 800);
  assert.equal(cfComp[0].netAmount, 700);
  assert.equal(cfComp[0].previousCollectionsAmount, 1000);
  assert.equal(cfComp[0].previousExpensesAmount, 500);
  assert.equal(cfComp[0].previousNetAmount, 500);
});

test('isReviewFieldChoiceValid requires explicit choice and non-empty custom text when custom', () => {
  assert.equal(isReviewFieldChoiceValid(null, 'Daniel'), false);
  assert.equal(isReviewFieldChoiceValid(undefined, ''), false);
  assert.equal(isReviewFieldChoiceValid('existing', ''), true);
  assert.equal(isReviewFieldChoiceValid('applicant', ''), true);
  assert.equal(isReviewFieldChoiceValid('custom', '   '), false);
  assert.equal(isReviewFieldChoiceValid('custom', 'Corrected Value'), true);
});

test('filterMembersForMapping searches across name, member ID, village, and phone and surfaces suggested matches first', () => {
  const roster = [
    {
      id: 'm1',
      full_name: 'Alice Paul',
      member_number: 'BETHEL-10',
      village_name: 'Velachery',
      contact_phone: '9840011111',
      membership_status: 'active',
    },
    {
      id: 'm2',
      full_name: 'Daniel Thomas',
      member_number: 'BETHEL-42',
      village_name: 'Tambaram East',
      contact_phone: '9840198401',
      membership_status: 'active',
    },
    {
      id: 'm3',
      full_name: 'Samuel Rajan',
      member_number: 'BETHEL-77',
      village_name: 'Kallakurichi',
      contact_phone: '9884055555',
      membership_status: 'inactive',
    },
  ];

  // Empty search puts closest applicant match first
  const emptySearch = filterMembersForMapping(roster, '', {
    applicantName: 'Daniel Thomas',
    applicantPhone: '+91 98401 98401',
  });
  assert.deepEqual(emptySearch.suggestedIds, ['m2']);
  assert.equal(emptySearch.matches[0].id, 'm2');

  // Match by Member ID
  assert.deepEqual(
    filterMembersForMapping(roster, 'bethel-77').matches.map((m) => m.id),
    ['m3']
  );

  // Match by Village / City
  assert.deepEqual(
    filterMembersForMapping(roster, 'tambaram').matches.map((m) => m.id),
    ['m2']
  );

  // Match by Phone digits
  assert.deepEqual(
    filterMembersForMapping(roster, '055555').matches.map((m) => m.id),
    ['m3']
  );

  // Match by Full Name
  assert.deepEqual(
    filterMembersForMapping(roster, 'alice').matches.map((m) => m.id),
    ['m1']
  );
});

import {
  validateMemberPortalTargetUrl,
  validateUrlVanishApiKey,
  validateSafeShortenedUrl,
  parseUrlVanishResponse,
} from './domain-logic';

test('UrlVanish member portal URL and API key validators enforce safe schemes and inputs', () => {
  const validTarget = validateMemberPortalTargetUrl(
    'https://grace-bethel.example.com/member-portal?token=abc123def456'
  );
  assert.equal(validTarget.valid, true);

  assert.equal(validateMemberPortalTargetUrl('').valid, false);
  assert.equal(
    validateMemberPortalTargetUrl('https://grace-bethel.example.com/donations?token=abc').valid,
    false
  );
  assert.equal(
    validateMemberPortalTargetUrl('https://grace-bethel.example.com/member-portal').valid,
    false
  );
  assert.equal(
    validateMemberPortalTargetUrl('javascript:alert(1)').valid,
    false
  );
  assert.equal(
    validateMemberPortalTargetUrl('https://user:pass@grace-bethel.example.com/member-portal?token=abc').valid,
    false
  );

  assert.equal(validateUrlVanishApiKey('').valid, true);
  assert.equal(validateUrlVanishApiKey('uv_live_987654321').valid, true);
  assert.equal(validateUrlVanishApiKey('ab').valid, false);
  assert.equal(validateUrlVanishApiKey('uv key with spaces').valid, false);
});

test('UrlVanish response parser extracts safe HTTPS short links and rejects unsafe payloads', () => {
  const jsonOk = parseUrlVanishResponse(
    JSON.stringify({
      shorturl: 'https://urlvanish.com/aB3x9',
      alias: 'aB3x9',
      originalUrl: 'https://example.com/member-portal?token=123',
    })
  );
  assert.equal(jsonOk.ok, true);
  assert.equal(jsonOk.shortUrl, 'https://urlvanish.com/aB3x9');
  assert.equal(jsonOk.alias, 'aB3x9');

  const simpleOk = parseUrlVanishResponse('https://urlvanish.com/qW91z');
  assert.equal(simpleOk.ok, true);
  assert.equal(simpleOk.shortUrl, 'https://urlvanish.com/qW91z');

  const apiErr = parseUrlVanishResponse(JSON.stringify({ error: 'Rate limit exceeded' }));
  assert.equal(apiErr.ok, false);
  assert.equal(apiErr.error, 'Rate limit exceeded');

  // Blocks unsafe schemes and private targets
  assert.equal(validateSafeShortenedUrl('http://urlvanish.com/abc'), null);
  assert.equal(validateSafeShortenedUrl('javascript:alert(1)'), null);
  assert.equal(validateSafeShortenedUrl('https://localhost/abc'), null);
  assert.equal(validateSafeShortenedUrl('https://192.168.1.1/abc'), null);

  const unsafeJson = parseUrlVanishResponse(
    JSON.stringify({ shorturl: 'javascript:alert(1)' })
  );
  assert.equal(unsafeJson.ok, false);
});

import {
  DEFAULT_LEADERBOARD_PREFERENCES,
  maskLeaderboardDonorName,
  normalizeLeaderboardPreferences,
} from './domain-logic';

test('maskLeaderboardDonorName partially masks each word while handling whitespace, single words, and Unicode', () => {
  assert.equal(maskLeaderboardDonorName('Rajan Kumar'), 'R*** K***');
  assert.equal(maskLeaderboardDonorName('  rajan   kumar  thomas '), 'r*** k*** t***');
  assert.equal(maskLeaderboardDonorName('Mary'), 'M***');
  assert.equal(maskLeaderboardDonorName(''), 'M***');
  assert.equal(maskLeaderboardDonorName(null), 'M***');
  assert.equal(maskLeaderboardDonorName('કુમાર પટેલ'), 'કુ*** પ***');
});

test('normalizeLeaderboardPreferences enforces defaults and handles partial or invalid payloads', () => {
  assert.deepEqual(normalizeLeaderboardPreferences(null), DEFAULT_LEADERBOARD_PREFERENCES);
  assert.deepEqual(normalizeLeaderboardPreferences(undefined), DEFAULT_LEADERBOARD_PREFERENCES);
  assert.deepEqual(normalizeLeaderboardPreferences([]), DEFAULT_LEADERBOARD_PREFERENCES);

  assert.deepEqual(
    normalizeLeaderboardPreferences({
      mask_member_names: true,
    }),
    {
      mask_member_names: true,
      show_to_members: true,
      show_in_share_links: true,
    }
  );

  assert.deepEqual(
    normalizeLeaderboardPreferences({
      mask_member_names: true,
      show_to_members: false,
      show_in_share_links: false,
    }),
    {
      mask_member_names: true,
      show_to_members: false,
      show_in_share_links: false,
    }
  );

  assert.deepEqual(
    normalizeLeaderboardPreferences({
      mask_member_names: 'yes',
      show_to_members: 0,
      show_in_share_links: null,
    }),
    DEFAULT_LEADERBOARD_PREFERENCES
  );
});

import {
  buildProfileSearchOrFilter,
  filterStaffCandidates,
  type StaffCandidateOption,
} from './domain-logic';

test('buildProfileSearchOrFilter builds escaped PostgREST OR clause across name, email, and phone', () => {
  assert.equal(buildProfileSearchOrFilter('   '), null);
  assert.equal(
    buildProfileSearchOrFilter('grace'),
    'full_name.ilike.%grace%,email.ilike.%grace%,phone.ilike.%grace%'
  );
  assert.equal(
    buildProfileSearchOrFilter('100%_test,(admin)'),
    'full_name.ilike.%100\\%\\_test admin%,email.ilike.%100\\%\\_test admin%,phone.ilike.%100\\%\\_test admin%'
  );
});

test('filterStaffCandidates matches by name, email, phone digits, and member number with limit cap', () => {
  const candidates: StaffCandidateOption[] = [
    {
      user_id: 'u-1',
      full_name: 'Grace Thomas',
      email: 'grace@bethel.org',
      phone: '9840000001',
      member_id: null,
      member_number: null,
      village_name: null,
      membership_status: null,
      collector_status: null,
    },
    {
      user_id: 'u-2',
      full_name: 'David Paul',
      email: 'david.paul@gmail.com',
      phone: '9840000002',
      member_id: 'm-1',
      member_number: 'M-0042',
      village_name: 'Tambaram',
      membership_status: 'active',
      collector_status: 'approved',
    },
    {
      user_id: 'u-3',
      full_name: 'Rebecca Joseph',
      email: 'rebecca@church.in',
      phone: '9884012345',
      member_id: 'm-2',
      member_number: 'M-0044',
      village_name: 'Guindy',
      membership_status: 'active',
      collector_status: null,
    },
  ];

  // Blank query respects cap
  assert.equal(filterStaffCandidates(candidates, '', 2).length, 2);

  // Name match
  assert.deepEqual(
    filterStaffCandidates(candidates, 'grace').map((c) => c.user_id),
    ['u-1']
  );

  // Email match
  assert.deepEqual(
    filterStaffCandidates(candidates, 'church.in').map((c) => c.user_id),
    ['u-3']
  );

  // Formatted phone digits match
  assert.deepEqual(
    filterStaffCandidates(candidates, '98840-12345').map((c) => c.user_id),
    ['u-3']
  );

  // Member number match
  assert.deepEqual(
    filterStaffCandidates(candidates, 'M-0042').map((c) => c.user_id),
    ['u-2']
  );
});

import {
  sortReceivingAccountsCashFirst,
  pickDefaultCashReceivingAccountId,
  filterDonationCategories,
} from './domain-logic';

test('sortReceivingAccountsCashFirst and pickDefaultCashReceivingAccountId prioritize cash accounts', () => {
  const accounts = [
    { id: 'acc-bank-1', account_name: 'Axis Bank Savings', account_type: 'bank' },
    { id: 'acc-cash-2', account_name: 'Sunday Cash Box', account_type: 'cash' },
    { id: 'acc-bank-2', account_name: 'HDFC General Fund', account_type: 'bank' },
    { id: 'acc-cash-1', account_name: 'Main Petty Cash', account_type: 'cash' },
  ];

  const sorted = sortReceivingAccountsCashFirst(accounts);
  assert.deepEqual(
    sorted.map((a) => a.id),
    ['acc-cash-1', 'acc-cash-2', 'acc-bank-1', 'acc-bank-2']
  );
  assert.equal(pickDefaultCashReceivingAccountId(accounts), 'acc-cash-1');

  // Falls back cleanly when no cash account exists
  const bankOnly = [
    { id: 'b2', account_name: 'SBI Trust', account_type: 'bank' },
    { id: 'b1', account_name: 'Axis Trust', account_type: 'bank' },
  ];
  assert.equal(pickDefaultCashReceivingAccountId(bankOnly), 'b1');
  assert.equal(pickDefaultCashReceivingAccountId([]), '');
});

test('filterDonationCategories matches name and description with prefix priority', () => {
  const categories = [
    { id: 'c1', name: 'General Offering', description: 'Weekly Sunday service' },
    { id: 'c2', name: 'Tithe', description: 'Monthly tenth contribution' },
    { id: 'c3', name: 'Thanksgiving Offering', description: 'Special thanksgiving gift' },
    { id: 'c4', name: 'Building Fund', description: 'Sanctuary tithe & construction' },
  ];

  assert.equal(filterDonationCategories(categories, '').length, 4);
  assert.deepEqual(
    filterDonationCategories(categories, 'tithe').map((c) => c.id),
    ['c2', 'c4']
  );
  assert.deepEqual(
    filterDonationCategories(categories, 'thanks').map((c) => c.id),
    ['c3']
  );
  assert.deepEqual(
    filterDonationCategories(categories, 'sunday').map((c) => c.id),
    ['c1']
  );
});

import {
  buildPayeeSuggestions,
  filterPayeeSuggestions,
} from './domain-logic';

test('buildPayeeSuggestions deduplicates case-insensitively, collapses spaces, and sorts alphabetically', () => {
  const suggestions = buildPayeeSuggestions([
    '  TNEB   Electricity  ',
    'tneb electricity',
    'City Water Works',
    null,
    '   ',
    'Alpha Stationery',
  ]);

  assert.deepEqual(suggestions, [
    'Alpha Stationery',
    'City Water Works',
    'TNEB Electricity',
  ]);
});

test('filterPayeeSuggestions prioritizes prefix matches and detects new payee entries accurately', () => {
  const suggestions = ['Alpha Stationery', 'City Water Works', 'Metro Water Supply', 'TNEB Electricity'];

  const waterFilter = filterPayeeSuggestions(suggestions, 'water');
  assert.deepEqual(waterFilter.matches, ['City Water Works', 'Metro Water Supply']);
  assert.equal(waterFilter.canAddNew, true);

  const prefixFirst = filterPayeeSuggestions(['South TNEB', 'TNEB Electricity'], 'tneb');
  assert.deepEqual(prefixFirst.matches, ['TNEB Electricity', 'South TNEB']);
  assert.equal(prefixFirst.canAddNew, true);

  const exactMatch = filterPayeeSuggestions(suggestions, '  tneb electricity  ');
  assert.deepEqual(exactMatch.matches, ['TNEB Electricity']);
  assert.equal(exactMatch.canAddNew, false);
});

test('Analytics role permits read-only viewing and report exports while strictly denying all mutations', () => {
  // Permitted read-only / report export capabilities
  assert.equal(checkRolePermission('analytics', 'view_all_church_donations').allowed, true);
  assert.equal(checkRolePermission('analytics', 'view_own_donations_only').allowed, true);
  assert.equal(checkRolePermission('analytics', 'generate_bulk_reports').allowed, true);

  // Strictly denied write, edit, approval, staff management, share link, and settings actions
  const deniedActions = [
    'create_church',
    'manage_staff_roles',
    'configure_church_settings',
    'assign_collector_role',
    'create_member',
    'edit_member_basic',
    'change_member_status',
    'edit_village_name',
    'edit_gender',
    'create_donation',
    'edit_donation',
    'cancel_donation',
    'correct_receipt_number',
    'approve_access_request',
    'manage_member_share_links',
  ] as const;

  for (const action of deniedActions) {
    const res = checkRolePermission('analytics', action);
    assert.equal(res.allowed, false, `Expected analytics role to be denied action: ${action}`);
  }
});

import {
  canAccessPersonalDonationView,
  canGenerateBulkFinancialReports,
} from './domain-logic';

test('Accountant, Analytics, and Collector receive personal Member-style donation view while bulk reports stay restricted', () => {
  assert.equal(canAccessPersonalDonationView('accountant'), true);
  assert.equal(canAccessPersonalDonationView('analytics'), true);
  assert.equal(canAccessPersonalDonationView('collector'), true);

  // Member already defaults to Member Dashboard; Platform Admin & None do not show staff personal tab
  assert.equal(canAccessPersonalDonationView('member'), false);
  assert.equal(canAccessPersonalDonationView('platform_admin'), false);
  assert.equal(canAccessPersonalDonationView('none'), false);

  // Collectors and Members only access personal statements, while Accountant/Analytics/Admin access bulk reports
  assert.equal(canGenerateBulkFinancialReports('platform_admin'), true);
  assert.equal(canGenerateBulkFinancialReports('accountant'), true);
  assert.equal(canGenerateBulkFinancialReports('analytics'), true);
  assert.equal(canGenerateBulkFinancialReports('collector'), false);
  assert.equal(canGenerateBulkFinancialReports('member'), false);
  assert.equal(canGenerateBulkFinancialReports('none'), false);
});

import {
  canViewMemberBirthdays,
  getCurrentWeekMondayToSunday,
  getWeeklyActiveMemberBirthdays,
} from './domain-logic';

test('Member dashboard birthdays are strictly restricted to Platform Admin, Accountant, and Analytics', () => {
  assert.equal(canViewMemberBirthdays('platform_admin'), true);
  assert.equal(canViewMemberBirthdays('accountant'), true);
  assert.equal(canViewMemberBirthdays('analytics'), true);

  assert.equal(canViewMemberBirthdays('collector'), false);
  assert.equal(canViewMemberBirthdays('member'), false);
  assert.equal(canViewMemberBirthdays('none'), false);
});

test('getCurrentWeekMondayToSunday computes exact Monday-Sunday window across weekdays and year boundaries', () => {
  // Friday 2026-12-04 -> Mon 2026-11-30 to Sun 2026-12-06
  const decWeek = getCurrentWeekMondayToSunday('2026-12-04');
  assert.equal(decWeek.todayIso, '2026-12-04');
  assert.equal(decWeek.mondayIso, '2026-11-30');
  assert.equal(decWeek.sundayIso, '2026-12-06');
  assert.equal(decWeek.weekDays[0].weekdayShort, 'Mon');
  assert.equal(decWeek.weekDays[6].weekdayShort, 'Sun');
  assert.equal(decWeek.weekDays.find((d) => d.isToday)?.isoDate, '2026-12-04');

  // Sunday 2026-12-06 stays in the SAME Mon 2026-11-30 to Sun 2026-12-06 week
  const sunSameWeek = getCurrentWeekMondayToSunday('2026-12-06');
  assert.equal(sunSameWeek.mondayIso, '2026-11-30');
  assert.equal(sunSameWeek.sundayIso, '2026-12-06');

  // Year boundary: Thursday 2026-12-31 -> Mon 2026-12-28 to Sun 2027-01-03
  const nyWeek = getCurrentWeekMondayToSunday('2026-12-31');
  assert.equal(nyWeek.mondayIso, '2026-12-28');
  assert.equal(nyWeek.sundayIso, '2027-01-03');
  assert.equal(nyWeek.rangeLabel, '28 Dec 2026 – 03 Jan 2027');
});

test('getWeeklyActiveMemberBirthdays filters active members in Mon-Sun window, computes turning age, and sorts chronologically', () => {
  const members = [
    { id: 'm1', full_name: 'Samuel Raj', membership_status: 'active', date_of_birth: '1992-12-06' }, // Sun -> turns 34
    { id: 'm2', full_name: 'Ananya Grace', membership_status: 'active', date_of_birth: '1996-11-30' }, // Mon -> turns 30
    { id: 'm3', full_name: 'David Paul', membership_status: 'active', date_of_birth: '1988-12-04' }, // Today Fri -> turns 38
    { id: 'm4', full_name: 'Inactive Member', membership_status: 'inactive', date_of_birth: '1990-12-04' }, // Excluded: inactive
    { id: 'm5', full_name: 'Next Week Member', membership_status: 'active', date_of_birth: '1990-12-07' }, // Excluded: Mon next week
    { id: 'm6', full_name: 'No DOB Member', membership_status: 'active', date_of_birth: null }, // Excluded: null DOB
  ];

  const res = getWeeklyActiveMemberBirthdays(members, '2026-12-04');
  assert.deepEqual(
    res.birthdays.map((b) => ({
      id: b.id,
      fullName: b.fullName,
      birthdayIso: b.birthdayIso,
      turningAge: b.turningAge,
      isToday: b.isToday,
    })),
    [
      { id: 'm2', fullName: 'Ananya Grace', birthdayIso: '2026-11-30', turningAge: 30, isToday: false },
      { id: 'm3', fullName: 'David Paul', birthdayIso: '2026-12-04', turningAge: 38, isToday: true },
      { id: 'm1', fullName: 'Samuel Raj', birthdayIso: '2026-12-06', turningAge: 34, isToday: false },
    ]
  );

  // Year rollover week (2026-12-28 to 2027-01-03): Jan 2 birthday uses 2027 for turning age
  const nyMembers = [
    { id: 'ny1', full_name: 'Esther Mary', membership_status: 'active', date_of_birth: '2000-01-02' },
    { id: 'ny2', full_name: 'Joshua Isaac', membership_status: 'active', date_of_birth: '1995-12-29' },
  ];
  const nyRes = getWeeklyActiveMemberBirthdays(nyMembers, '2026-12-31');
  assert.deepEqual(
    nyRes.birthdays.map((b) => ({ id: b.id, birthdayIso: b.birthdayIso, turningAge: b.turningAge })),
    [
      { id: 'ny2', birthdayIso: '2026-12-29', turningAge: 31 },
      { id: 'ny1', birthdayIso: '2027-01-02', turningAge: 27 },
    ]
  );

  // Leap-year DOB (Feb 29) observed on Feb 28 in non-leap year 2026
  const leapRes = getWeeklyActiveMemberBirthdays(
    [{ id: 'l1', full_name: 'Leap Member', membership_status: 'active', date_of_birth: '2000-02-29' }],
    '2026-02-26'
  );
  assert.equal(leapRes.birthdays.length, 1);
  assert.equal(leapRes.birthdays[0].birthdayIso, '2026-02-28');
  assert.equal(leapRes.birthdays[0].turningAge, 26);
});

import {
  validateAccountOpeningBalanceInput,
  getEarliestOpeningBalanceDate,
  computeAccountFundBalances,
} from './domain-logic';

test('validateAccountOpeningBalanceInput validates non-negative amounts, comma formatting, calendar dates, and fallbacks', () => {
  const validComma = validateAccountOpeningBalanceInput({
    openingBalance: '1,25,000.50',
    openingDate: '2026-04-01',
    notes: '  Brought forward from FY 2025-26 ledger  ',
  });
  assert.equal(validComma.valid, true);
  assert.deepEqual(validComma.normalized, {
    opening_balance: 125000.5,
    opening_date: '2026-04-01',
    notes: 'Brought forward from FY 2025-26 ledger',
  });

  // Blank or zero opening balance uses defaultOpeningDate fallback and normalizes to 0
  const zeroDefault = validateAccountOpeningBalanceInput({
    openingBalance: '',
    openingDate: '',
    defaultOpeningDate: '2026-04-01',
  });
  assert.equal(zeroDefault.valid, true);
  assert.equal(zeroDefault.normalized.opening_balance, 0);
  assert.equal(zeroDefault.normalized.opening_date, '2026-04-01');
  assert.equal(zeroDefault.normalized.notes, null);

  // Rejects negative amounts
  const neg = validateAccountOpeningBalanceInput({
    openingBalance: -500,
    openingDate: '2026-04-01',
  });
  assert.equal(neg.valid, false);
  assert.match(neg.error || '', /negative/i);

  // Rejects non-numeric strings
  const badText = validateAccountOpeningBalanceInput({
    openingBalance: 'abc',
    openingDate: '2026-04-01',
  });
  assert.equal(badText.valid, false);

  // Rejects impossible calendar dates (Feb 30)
  const badDate = validateAccountOpeningBalanceInput({
    openingBalance: 1000,
    openingDate: '2026-02-30',
  });
  assert.equal(badDate.valid, false);
  assert.match(badDate.error || '', /valid opening balance date/i);

  // Rejects overflow above NUMERIC(14,2)
  const overflow = validateAccountOpeningBalanceInput({
    openingBalance: '1000000000000',
    openingDate: '2026-04-01',
  });
  assert.equal(overflow.valid, false);
});

test('computeAccountFundBalances handles no-opening accounts, same-FY, cross-FY carry-forward, historical FY, mid-FY cutover, and soft-deleted rows', () => {
  const accounts = [
    { id: 'acc-cash', account_name: 'General Cash', account_type: 'cash' as const, is_active: true },
    { id: 'acc-bank', account_name: 'SBI Trust Bank', account_type: 'bank' as const, bank_name: 'SBI', account_number_mask: '•••• 1234', is_active: true },
    { id: 'acc-mid', account_name: 'Building Fund', account_type: 'bank' as const, is_active: true },
    { id: 'acc-none', account_name: 'Unconfigured Petty Cash', account_type: 'cash' as const, is_active: true },
  ];

  const openingBalances = [
    { receiving_account_id: 'acc-cash', opening_balance: 15000, opening_date: '2026-04-01', notes: 'Cash box count' },
    { receiving_account_id: 'acc-bank', opening_balance: 125000, opening_date: '2026-04-01', notes: null },
    { receiving_account_id: 'acc-mid', opening_balance: 50000, opening_date: '2026-10-01', notes: 'Mid-year audit cutover' },
  ];

  assert.equal(getEarliestOpeningBalanceDate(openingBalances), '2026-04-01');
  assert.equal(getEarliestOpeningBalanceDate([]), null);

  const donations = [
    // Prior FY (FY 2025-26, before opening_date)
    { amount: 9000, donation_date: '2026-02-10', receiving_account_id: 'acc-cash', deleted_at: null },
    // FY 2026-27
    { amount: 5000, donation_date: '2026-05-01', receiving_account_id: 'acc-cash', deleted_at: null },
    { amount: 40000, donation_date: '2026-06-15', receiving_account_id: 'acc-bank', deleted_at: null },
    // Soft-deleted donation in FY 2026-27 must be excluded
    { amount: 99999, donation_date: '2026-06-20', receiving_account_id: 'acc-bank', deleted_at: '2026-06-21T00:00:00Z' },
    // Mid-FY cutover account: pre-cutover donation (2026-07-01) must be excluded in FY 2026-27 to prevent double counting
    { amount: 10000, donation_date: '2026-07-01', receiving_account_id: 'acc-mid', deleted_at: null },
    { amount: 25000, donation_date: '2026-11-12', receiving_account_id: 'acc-mid', deleted_at: null },
    // Account without opening record
    { amount: 3000, donation_date: '2026-08-01', receiving_account_id: 'acc-none', deleted_at: null },
    // FY 2027-28 activity
    { amount: 8000, donation_date: '2027-04-15', receiving_account_id: 'acc-cash', deleted_at: null },
  ];

  const expenses = [
    // FY 2026-27
    { amount: 2000, expense_date: '2026-05-20', paid_from_account_id: 'acc-cash', deleted_at: null },
    { amount: 15000, expense_date: '2026-07-10', paid_from_account_id: 'acc-bank', deleted_at: null },
    // Soft-deleted expense must be excluded
    { amount: 50000, expense_date: '2026-07-11', paid_from_account_id: 'acc-bank', deleted_at: '2026-07-12T00:00:00Z' },
    // Mid-FY cutover account: pre-cutover expense excluded, post-cutover included
    { amount: 4000, expense_date: '2026-08-05', paid_from_account_id: 'acc-mid', deleted_at: null },
    { amount: 5000, expense_date: '2026-12-01', paid_from_account_id: 'acc-mid', deleted_at: null },
    // Account without opening record
    { amount: 1200, expense_date: '2026-09-01', paid_from_account_id: 'acc-none', deleted_at: null },
    // FY 2027-28 activity
    { amount: 3500, expense_date: '2027-05-01', paid_from_account_id: 'acc-cash', deleted_at: null },
  ];

  // 1. FY 2026-27 evaluation
  const fy26 = computeAccountFundBalances({
    accounts,
    openingBalances,
    donations,
    expenses,
    periodStart: '2026-04-01',
    periodEnd: '2027-03-31',
  });

  const cash26 = fy26.accounts.find((a) => a.accountId === 'acc-cash')!;
  assert.equal(cash26.openingBalance, 15000);
  assert.equal(cash26.periodCollections, 5000);
  assert.equal(cash26.periodExpenses, 2000);
  assert.equal(cash26.closingBalance, 18000);

  const bank26 = fy26.accounts.find((a) => a.accountId === 'acc-bank')!;
  assert.equal(bank26.openingBalance, 125000);
  assert.equal(bank26.periodCollections, 40000);
  assert.equal(bank26.periodExpenses, 15000);
  assert.equal(bank26.closingBalance, 150000);

  const mid26 = fy26.accounts.find((a) => a.accountId === 'acc-mid')!;
  assert.equal(mid26.openingBalance, 50000);
  assert.equal(mid26.periodCollections, 25000); // 10,000 before 2026-10-01 excluded
  assert.equal(mid26.periodExpenses, 5000); // 4,000 before 2026-10-01 excluded
  assert.equal(mid26.closingBalance, 70000);

  const none26 = fy26.accounts.find((a) => a.accountId === 'acc-none')!;
  assert.equal(none26.hasOpeningRecord, false);
  assert.equal(none26.openingBalance, 0);
  assert.equal(none26.periodCollections, 3000);
  assert.equal(none26.periodExpenses, 1200);
  assert.equal(none26.closingBalance, 1800);

  assert.deepEqual(fy26.totals, {
    openingBalance: 190000,
    collections: 73000,
    expenses: 23200,
    netMovement: 49800,
    closingBalance: 239800,
  });

  // 2. FY 2027-28 automatic carry-forward
  const fy27 = computeAccountFundBalances({
    accounts,
    openingBalances,
    donations,
    expenses,
    periodStart: '2027-04-01',
    periodEnd: '2028-03-31',
  });

  const cash27 = fy27.accounts.find((a) => a.accountId === 'acc-cash')!;
  assert.equal(cash27.openingBalance, 18000); // Carried forward from FY 2026-27 closing
  assert.equal(cash27.periodCollections, 8000);
  assert.equal(cash27.periodExpenses, 3500);
  assert.equal(cash27.closingBalance, 22500);

  const bank27 = fy27.accounts.find((a) => a.accountId === 'acc-bank')!;
  assert.equal(bank27.openingBalance, 150000);
  assert.equal(bank27.closingBalance, 150000);

  const mid27 = fy27.accounts.find((a) => a.accountId === 'acc-mid')!;
  assert.equal(mid27.openingBalance, 70000);
  assert.equal(mid27.closingBalance, 70000);

  // 3. Historical FY 2025-26 (before opening_date)
  const fy25 = computeAccountFundBalances({
    accounts,
    openingBalances,
    donations,
    expenses,
    periodStart: '2025-04-01',
    periodEnd: '2026-03-31',
  });

  const cash25 = fy25.accounts.find((a) => a.accountId === 'acc-cash')!;
  assert.equal(cash25.isBeforeOpeningDate, true);
  assert.equal(cash25.openingBalance, 0);
  assert.equal(cash25.periodCollections, 9000);
  assert.equal(cash25.closingBalance, 9000);
});



