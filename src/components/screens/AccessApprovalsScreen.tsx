import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllPages } from '../../lib/supabase-pagination';
import type { AccessRequest, Member, Gender } from '../../types/database';
import {
  GENDER_LABELS,
  resolveReviewedField,
  isReviewFieldChoiceValid,
  filterMembersForMapping,
  type MergeChoice,
  buildVillageSuggestions,
} from '../../lib/domain-logic';
import { Modal, ReasonModal } from '../common/Modals';
import { VillageCityInput } from '../common/VillageCityInput';
import {
  UserCheck,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  UserPlus,
  Link as LinkIcon,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  X,
  Edit3,
} from 'lucide-react';

type ReviewFieldKey = 'fullName' | 'dateOfBirth' | 'phone' | 'villageName' | 'gender';
type ReviewWizardStep = 'select_member' | ReviewFieldKey | 'summary';

const REVIEW_FIELD_ORDER: ReviewFieldKey[] = [
  'fullName',
  'dateOfBirth',
  'phone',
  'villageName',
  'gender',
];

const REVIEW_FIELD_META: Record<
  ReviewFieldKey,
  {
    label: string;
    prompt: string;
    emptyExistingLabel: string;
    emptyApplicantLabel: string;
  }
> = {
  fullName: {
    label: 'Full Name',
    prompt: 'Select which Full Name should be saved on the member profile.',
    emptyExistingLabel: 'Not recorded',
    emptyApplicantLabel: 'Not provided',
  },
  dateOfBirth: {
    label: 'Date of Birth',
    prompt: 'Select which Date of Birth should be kept on the member profile.',
    emptyExistingLabel: 'Not recorded',
    emptyApplicantLabel: 'Not provided',
  },
  phone: {
    label: 'Mobile Number',
    prompt: 'Select which Mobile Number should be linked to this member.',
    emptyExistingLabel: 'Not recorded',
    emptyApplicantLabel: 'Not provided',
  },
  villageName: {
    label: 'Village / City',
    prompt: 'Select which Village or City Name applies to this member.',
    emptyExistingLabel: 'Not recorded',
    emptyApplicantLabel: 'Not provided',
  },
  gender: {
    label: 'Gender',
    prompt: 'Select which Gender value should be saved on the member profile.',
    emptyExistingLabel: 'Not recorded',
    emptyApplicantLabel: 'Not provided',
  },
};

const EMPTY_CHOICES: Record<ReviewFieldKey, MergeChoice | null> = {
  fullName: null,
  dateOfBirth: null,
  phone: null,
  villageName: null,
  gender: null,
};

export const AccessApprovalsScreen: React.FC = () => {
  const { activeChurch, activeRole, isPlatformAdmin, refreshUserData, refreshPendingApprovals } =
    useAuth();
  const canReviewApprovals = isPlatformAdmin || activeRole === 'accountant';
  const canViewApprovals = canReviewApprovals || activeRole === 'analytics';

  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [customVillages, setCustomVillages] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<
    'pending' | 'approved' | 'rejected' | 'returned_for_correction'
  >('pending');

  // Step-by-Step Approval Wizard State
  const [selectedRequest, setSelectedRequest] = useState<AccessRequest | null>(null);
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<ReviewWizardStep>('select_member');
  const [approvalMode, setApprovalMode] = useState<'link_existing' | 'create_new'>('link_existing');
  const [chosenMemberId, setChosenMemberId] = useState('');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');

  // Field Choice Tracking: null until explicitly selected by reviewer
  const [choices, setChoices] = useState<Record<ReviewFieldKey, MergeChoice | null>>({
    ...EMPTY_CHOICES,
  });

  // Custom Override Values
  const [customValues, setCustomValues] = useState<Record<ReviewFieldKey, string>>({
    fullName: '',
    dateOfBirth: '',
    phone: '',
    villageName: '',
    gender: '',
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Return for Correction Modal State
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [returnTargetRequest, setReturnTargetRequest] = useState<AccessRequest | null>(null);

  // Reject Modal State
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectTargetRequest, setRejectTargetRequest] = useState<AccessRequest | null>(null);

  const fetchRequestsAndMembers = async () => {
    if (!supabase || !activeChurch) {
      const mockRequests: AccessRequest[] = [
        {
          id: 'req-1',
          church_id: activeChurch?.id || 'c1',
          user_id: 'user-app-1',
          applicant_name: 'Daniel Thomas',
          applicant_email: 'daniel.thomas@gmail.com',
          applicant_phone: '9840198401',
          date_of_birth: '1991-08-24',
          gender: 'male',
          village_name: 'Tambaram East',
          submission_version: 1,
          is_draft: false,
          status: 'pending',
          requested_at: new Date(Date.now() - 3600000).toISOString(),
          decided_at: null,
          decided_by: null,
          decision_reason: null,
          linked_member_id: null,
        },
        {
          id: 'req-2',
          church_id: activeChurch?.id || 'c1',
          user_id: 'user-app-2',
          applicant_name: 'Rebecca Samuel',
          applicant_email: 'rebecca.s@example.org',
          applicant_phone: '9884012345',
          date_of_birth: '1995-03-12',
          gender: 'female',
          village_name: 'Kallakurichi',
          submission_version: 2,
          is_draft: false,
          status: 'pending',
          requested_at: new Date(Date.now() - 86400000).toISOString(),
          decided_at: null,
          decided_by: null,
          decision_reason: null,
          linked_member_id: null,
        },
      ];
      setRequests(mockRequests);

      const mockMembers: Member[] = [
        {
          id: 'mem-1',
          church_id: activeChurch?.id || 'c1',
          member_number: 'M-0001',
          full_name: 'Daniel Thomas (Senior)',
          contact_phone: '9840198400',
          village_name: 'Tambaram',
          gender: 'male',
          date_of_birth: '1962-04-10',
          joining_date: '2020-01-01',
          membership_status: 'active',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          created_by: null,
          updated_by: null,
        },
        {
          id: 'mem-2',
          church_id: activeChurch?.id || 'c1',
          member_number: 'M-0002',
          full_name: 'Rebecca Samuel',
          contact_phone: '9884000000',
          village_name: 'Kallakurichi Old Town',
          gender: 'female',
          date_of_birth: null,
          joining_date: '2021-05-10',
          membership_status: 'active',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          created_by: null,
          updated_by: null,
        },
      ];
      setMembers(mockMembers);
      setIsLoading(false);
      return;
    }

    const client = supabase;
    setIsLoading(true);
    try {
      const [{ data: reqData }, allMembers] = await Promise.all([
        client
          .from('access_requests')
          .select('*, church:churches(*)')
          .eq('church_id', activeChurch.id)
          .order('requested_at', { ascending: false }),
        fetchAllPages<Member>((from, to) =>
          client
            .from('members')
            .select('*')
            .eq('church_id', activeChurch.id)
            .order('full_name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ]);

      setRequests((reqData as AccessRequest[]) || []);
      setMembers(allMembers || []);
      await refreshPendingApprovals();
    } catch (err) {
      console.error('Error fetching access requests:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!canViewApprovals) {
      setRequests([]);
      setMembers([]);
      setIsLoading(false);
      return;
    }
    void fetchRequestsAndMembers();
  }, [activeChurch, canViewApprovals]);

  const selectedExistingMember = useMemo(
    () => members.find((m) => m.id === chosenMemberId) || null,
    [members, chosenMemberId]
  );

  const memberSearchResult = useMemo(
    () =>
      filterMembersForMapping(members, memberSearchQuery, {
        applicantName: selectedRequest?.applicant_name,
        applicantPhone: selectedRequest?.applicant_phone,
      }),
    [members, memberSearchQuery, selectedRequest]
  );

  const suggestedMemberIdSet = useMemo(
    () => new Set(memberSearchResult.suggestedIds),
    [memberSearchResult.suggestedIds]
  );

  const openApproveModal = (req: AccessRequest) => {
    if (!canReviewApprovals) return;
    setSelectedRequest(req);
    setApprovalMode('link_existing');
    setChosenMemberId('');
    setMemberSearchQuery('');
    setWizardStep('select_member');
    setChoices({ ...EMPTY_CHOICES });
    setCustomValues({
      fullName: req.applicant_name,
      dateOfBirth: req.date_of_birth || '',
      phone: req.applicant_phone || '',
      villageName: req.village_name || '',
      gender: req.gender || '',
    });
    setActionError(null);
    setIsApproveModalOpen(true);
  };

  const handleSelectExistingMember = (memberId: string) => {
    if (memberId !== chosenMemberId) {
      setChosenMemberId(memberId);
      // Clear any previous field selections so reviewer explicitly confirms against newly picked member
      setChoices({ ...EMPTY_CHOICES });
    }
    setActionError(null);
  };

  const handleSwitchApprovalMode = (nextMode: 'link_existing' | 'create_new') => {
    setApprovalMode(nextMode);
    setActionError(null);
  };

  // Compute final reviewed values
  const finalFullName =
    approvalMode === 'create_new'
      ? selectedRequest?.applicant_name || null
      : resolveReviewedField(
          selectedExistingMember?.full_name,
          selectedRequest?.applicant_name,
          choices.fullName,
          customValues.fullName
        );

  const finalDateOfBirth =
    approvalMode === 'create_new'
      ? selectedRequest?.date_of_birth || null
      : resolveReviewedField(
          selectedExistingMember?.date_of_birth,
          selectedRequest?.date_of_birth,
          choices.dateOfBirth,
          customValues.dateOfBirth
        );

  const finalPhone =
    approvalMode === 'create_new'
      ? selectedRequest?.applicant_phone || null
      : resolveReviewedField(
          selectedExistingMember?.contact_phone,
          selectedRequest?.applicant_phone,
          choices.phone,
          customValues.phone
        );

  const finalVillageName =
    approvalMode === 'create_new'
      ? selectedRequest?.village_name || null
      : resolveReviewedField(
          selectedExistingMember?.village_name,
          selectedRequest?.village_name,
          choices.villageName,
          customValues.villageName
        );

  const finalGender =
    approvalMode === 'create_new'
      ? selectedRequest?.gender || null
      : resolveReviewedField(
          selectedExistingMember?.gender,
          selectedRequest?.gender,
          choices.gender,
          customValues.gender
        );

  const villageOptions = useMemo(
    () =>
      buildVillageSuggestions([
        ...members.map((m) => m.village_name),
        ...requests.map((r) => r.village_name),
        ...customVillages,
      ]),
    [members, requests, customVillages]
  );

  // Duplicate member warning in create_new mode
  const duplicateWarning =
    approvalMode === 'create_new' &&
    selectedRequest &&
    members.some(
      (m) =>
        m.full_name.toLowerCase() === selectedRequest.applicant_name.toLowerCase() ||
        (m.contact_phone &&
          selectedRequest.applicant_phone &&
          m.contact_phone.replace(/\D/g, '').endsWith(selectedRequest.applicant_phone.replace(/\D/g, '').slice(-8)))
    );

  // Wizard step navigation helpers
  const activeStepFlow: ReviewWizardStep[] =
    approvalMode === 'create_new'
      ? ['select_member', 'summary']
      : ['select_member', ...REVIEW_FIELD_ORDER, 'summary'];

  const currentStepIndex = Math.max(0, activeStepFlow.indexOf(wizardStep));
  const totalSteps = activeStepFlow.length;

  const isFieldStep = (step: ReviewWizardStep): step is ReviewFieldKey =>
    REVIEW_FIELD_ORDER.includes(step as ReviewFieldKey);

  const canAdvanceFromCurrentStep = (() => {
    if (wizardStep === 'select_member') {
      if (approvalMode === 'create_new') return true;
      return Boolean(chosenMemberId && selectedExistingMember);
    }
    if (isFieldStep(wizardStep)) {
      return isReviewFieldChoiceValid(choices[wizardStep], customValues[wizardStep]);
    }
    return true;
  })();

  const areAllLinkChoicesSelected =
    approvalMode === 'create_new' ||
    REVIEW_FIELD_ORDER.every((k) => isReviewFieldChoiceValid(choices[k], customValues[k]));

  const handleNextStep = () => {
    setActionError(null);
    if (!canAdvanceFromCurrentStep) {
      if (wizardStep === 'select_member') {
        setActionError('Please search and select an existing church member to continue.');
      } else if (isFieldStep(wizardStep)) {
        setActionError(
          `Please select an option (Existing, Applicant, or Custom value) for ${REVIEW_FIELD_META[wizardStep].label}.`
        );
      }
      return;
    }
    const nextStep = activeStepFlow[currentStepIndex + 1];
    if (nextStep) {
      setWizardStep(nextStep);
    }
  };

  const handlePrevStep = () => {
    setActionError(null);
    const prevStep = activeStepFlow[currentStepIndex - 1];
    if (prevStep) {
      setWizardStep(prevStep);
    }
  };

  const getFieldDisplayValues = (
    field: ReviewFieldKey
  ): { existing: string; applicant: string; final: string } => {
    const meta = REVIEW_FIELD_META[field];
    if (!selectedRequest) {
      return {
        existing: meta.emptyExistingLabel,
        applicant: meta.emptyApplicantLabel,
        final: '—',
      };
    }

    switch (field) {
      case 'fullName':
        return {
          existing: selectedExistingMember?.full_name || meta.emptyExistingLabel,
          applicant: selectedRequest.applicant_name || meta.emptyApplicantLabel,
          final: finalFullName || '—',
        };
      case 'dateOfBirth':
        return {
          existing: selectedExistingMember?.date_of_birth || meta.emptyExistingLabel,
          applicant: selectedRequest.date_of_birth || meta.emptyApplicantLabel,
          final: finalDateOfBirth || '—',
        };
      case 'phone':
        return {
          existing: selectedExistingMember?.contact_phone || meta.emptyExistingLabel,
          applicant: selectedRequest.applicant_phone || meta.emptyApplicantLabel,
          final: finalPhone || '—',
        };
      case 'villageName':
        return {
          existing: selectedExistingMember?.village_name || meta.emptyExistingLabel,
          applicant: selectedRequest.village_name || meta.emptyApplicantLabel,
          final: finalVillageName || '—',
        };
      case 'gender':
        return {
          existing: selectedExistingMember?.gender
            ? GENDER_LABELS[selectedExistingMember.gender]
            : meta.emptyExistingLabel,
          applicant: selectedRequest.gender
            ? GENDER_LABELS[selectedRequest.gender]
            : meta.emptyApplicantLabel,
          final: finalGender ? GENDER_LABELS[finalGender as Gender] || finalGender : '—',
        };
    }
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;

    if (wizardStep !== 'summary') {
      handleNextStep();
      return;
    }

    if (approvalMode === 'link_existing') {
      if (!chosenMemberId) {
        setActionError('Please select an existing church member.');
        setWizardStep('select_member');
        return;
      }
      const missingField = REVIEW_FIELD_ORDER.find(
        (key) => !isReviewFieldChoiceValid(choices[key], customValues[key])
      );
      if (missingField) {
        setActionError(`Please confirm your choice for ${REVIEW_FIELD_META[missingField].label}.`);
        setWizardStep(missingField);
        return;
      }
    }

    setIsSubmitting(true);
    setActionError(null);

    try {
      if (supabase) {
        const { error } = await supabase.rpc('approve_access_request_v2', {
          p_request_id: selectedRequest.id,
          p_expected_version: selectedRequest.submission_version,
          p_member_id: approvalMode === 'link_existing' ? chosenMemberId : null,
          p_create_new: approvalMode === 'create_new',
          p_final_full_name: finalFullName,
          p_final_date_of_birth: finalDateOfBirth,
          p_final_phone: finalPhone,
          p_final_village_name: finalVillageName,
          p_final_gender: finalGender,
        });

        if (error) {
          if (error.message.includes('Stale review') || error.message.includes('version')) {
            setActionError(
              'Concurrency Alert: The applicant submitted a new profile version while you were reviewing. Please close and reload the latest submission.'
            );
            await fetchRequestsAndMembers();
            return;
          }
          throw error;
        }
      }

      setIsApproveModalOpen(false);
      setSelectedRequest(null);
      await fetchRequestsAndMembers();
      await Promise.all([refreshPendingApprovals(), refreshUserData()]);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReturnForCorrection = async (reason: string) => {
    if (!returnTargetRequest) return;
    setIsSubmitting(true);

    try {
      if (supabase) {
        const { error } = await supabase.rpc('return_access_request_for_correction', {
          p_request_id: returnTargetRequest.id,
          p_reason: reason.trim(),
        });
        if (error) throw error;
      }

      setIsReturnModalOpen(false);
      setReturnTargetRequest(null);
      await fetchRequestsAndMembers();
      await refreshPendingApprovals();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Return for correction failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTargetRequest) return;
    setIsSubmitting(true);

    try {
      if (supabase) {
        const { error } = await supabase
          .from('access_requests')
          .update({
            status: 'rejected',
            decided_at: new Date().toISOString(),
            decision_reason: reason.trim(),
          })
          .eq('id', rejectTargetRequest.id);

        if (error) throw error;
      }

      setIsRejectModalOpen(false);
      setRejectTargetRequest(null);
      await fetchRequestsAndMembers();
      await refreshPendingApprovals();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredRequests = requests.filter((r) => r.status === statusFilter);
  const displayedMemberMatches = memberSearchResult.matches.slice(0, 100);
  const hasMoreMemberMatches = memberSearchResult.matches.length > 100;

  if (!canViewApprovals) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-xs text-slate-300 space-y-2">
        <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Authorized Queue Access Required</span>
        </div>
        <p className="text-slate-400">
          Member access approvals are restricted to Church Accountants, Analytics users (view-only), and Platform Admins.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-sky-400" />
            <span>Member Access Approvals</span>
          </h1>
          <p className="text-xs text-slate-400">
            Accountant identity verification and member mapping queue for{' '}
            <strong className="text-slate-200">{activeChurch?.name}</strong>
          </p>
        </div>

        {/* Tab Filters */}
        <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs font-medium flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
              statusFilter === 'pending'
                ? 'bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Pending ({requests.filter((r) => r.status === 'pending').length})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('approved')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              statusFilter === 'approved'
                ? 'bg-slate-800 text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Approved
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('returned_for_correction')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              statusFilter === 'returned_for_correction'
                ? 'bg-slate-800 text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Returned ({requests.filter((r) => r.status === 'returned_for_correction').length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('rejected')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              statusFilter === 'rejected'
                ? 'bg-slate-800 text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Rejected
          </button>
        </div>
      </div>

      {/* Protocol Notice */}
      <div className="bg-sky-950/30 border border-sky-500/20 rounded-2xl p-4 text-xs text-slate-300 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <strong className="text-white block font-semibold">
            {canReviewApprovals
              ? 'Accountant Verification Protocol'
              : 'Accountant Verification Protocol (View-Only)'}
          </strong>
          <p className="text-slate-400 text-[11px] leading-relaxed">
            {canReviewApprovals
              ? 'Google authentication alone never grants access to church financial records. Review each applicant step by step—search and select an existing church member or create a new one, then confirm each field individually before approving access.'
              : 'You have view-only access to monitor onboarding requests and verification history. Only Church Accountants and Platform Admins can approve, return, or reject requests.'}
          </p>
        </div>
      </div>

      {/* Mobile Cards View (<= md) */}
      <div className="space-y-3 md:hidden">
        {isLoading ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
            Loading access requests...
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
            No access requests currently in {statusFilter.replace(/_/g, ' ')} status.
          </div>
        ) : (
          filteredRequests.map((req) => (
            <div
              key={req.id}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-white text-sm truncate">
                    {req.applicant_name}
                  </div>
                  <div className="font-mono text-[11px] text-sky-300 truncate">
                    {req.applicant_email}
                  </div>
                </div>
                <span className="font-mono text-[11px] text-slate-400 shrink-0">
                  v{req.submission_version || 1}
                </span>
              </div>

              <div className="text-[11px] text-slate-400 font-mono tabular-nums space-y-0.5">
                <div>
                  {req.applicant_phone || 'No phone'} · {req.village_name || 'No village'}
                </div>
                <div>
                  DOB: {req.date_of_birth || '—'} ·{' '}
                  {req.gender ? GENDER_LABELS[req.gender] : '—'}
                </div>
              </div>

              {req.status === 'pending' ? (
                canReviewApprovals ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => openApproveModal(req)}
                      className="flex-1 min-h-[44px] px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl transition-colors cursor-pointer text-xs whitespace-nowrap"
                    >
                      Review &amp; Map
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReturnTargetRequest(req);
                        setIsReturnModalOpen(true);
                      }}
                      className="min-h-[44px] px-3 py-2 bg-slate-800 hover:bg-orange-950/60 text-orange-400 rounded-xl transition-colors cursor-pointer text-xs"
                    >
                      Return
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectTargetRequest(req);
                        setIsRejectModalOpen(true);
                      }}
                      className="min-h-[44px] px-3 py-2 bg-slate-800 hover:bg-red-950/60 text-red-400 rounded-xl transition-colors cursor-pointer text-xs"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-800">
                    Pending review (View-only)
                  </div>
                )
              ) : (
                <div className="text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-800">
                  {req.decision_reason
                    ? req.decision_reason
                    : req.decided_at
                    ? `Decided ${new Date(req.decided_at).toLocaleDateString('en-IN')}`
                    : 'Processed'}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Desktop Table View (md+) */}
      <div className="hidden md:block bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-medium">
                <th className="py-3 px-4">Applicant</th>
                <th className="py-3 px-4">Google Identity</th>
                <th className="py-3 px-4">DOB / Gender</th>
                <th className="py-3 px-4">Village / City</th>
                <th className="py-3 px-4 text-center">Version</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Loading access requests...
                  </td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No access requests currently in {statusFilter.replace(/_/g, ' ')} status.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{req.applicant_name}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {req.applicant_phone || 'No phone'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 text-[11px]">
                      {req.applicant_email}
                    </td>
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="font-mono text-slate-300">{req.date_of_birth || '—'}</div>
                      <div className="text-[10px] text-slate-400 capitalize">
                        {req.gender ? GENDER_LABELS[req.gender] : '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      {req.village_name || <span className="text-slate-600">—</span>}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-[11px] text-sky-400">
                      v{req.submission_version || 1}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                          req.status === 'pending'
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                            : req.status === 'approved'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            : req.status === 'returned_for_correction'
                            ? 'bg-orange-500/20 text-orange-300 border-orange-500/30'
                            : 'bg-red-500/20 text-red-300 border-red-500/30'
                        }`}
                      >
                        {req.status.replace(/_/g, ' ').toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      {req.status === 'pending' && canReviewApprovals && (
                        <>
                          <button
                            type="button"
                            onClick={() => openApproveModal(req)}
                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-lg transition-colors cursor-pointer text-xs"
                          >
                            Review &amp; Map
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReturnTargetRequest(req);
                              setIsReturnModalOpen(true);
                            }}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-orange-950/60 text-orange-400 hover:text-orange-300 rounded-lg transition-colors cursor-pointer text-xs"
                            title="Return application to applicant for corrections"
                          >
                            Return
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectTargetRequest(req);
                              setIsRejectModalOpen(true);
                            }}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-red-950/60 text-red-400 hover:text-red-300 rounded-lg transition-colors cursor-pointer text-xs"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {req.status === 'pending' && !canReviewApprovals && (
                        <span className="text-slate-500 text-[11px] font-mono">
                          Pending review (View-only)
                        </span>
                      )}
                      {req.status !== 'pending' && (
                        <div className="text-slate-500 text-[11px] font-mono">
                          {req.decision_reason ? (
                            <span
                              title={req.decision_reason}
                              className="truncate max-w-[120px] inline-block"
                            >
                              {req.decision_reason}
                            </span>
                          ) : req.decided_at ? (
                            `Decided ${new Date(req.decided_at).toLocaleDateString('en-IN')}`
                          ) : (
                            'Processed'
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* STEP-BY-STEP MOBILE-FIRST REVIEW & MAP WIZARD MODAL */}
      {isApproveModalOpen && selectedRequest && (
        <Modal
          isOpen={isApproveModalOpen}
          onClose={() => setIsApproveModalOpen(false)}
          title={`Review & Map: ${selectedRequest.applicant_name}`}
          maxWidth="xl"
        >
          <form onSubmit={handleApproveSubmit} className="space-y-4 text-xs">
            {/* Step Progress Indicator */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                <span className="text-sky-300 font-semibold">
                  Step {currentStepIndex + 1} of {totalSteps}
                  {' · '}
                  {wizardStep === 'select_member'
                    ? 'Select Mapping Mode'
                    : wizardStep === 'summary'
                    ? 'Confirm & Approve'
                    : REVIEW_FIELD_META[wizardStep].label}
                </span>
                <span>v{selectedRequest.submission_version}</span>
              </div>
              <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${totalSteps}, minmax(0, 1fr))` }}>
                {activeStepFlow.map((stepId, idx) => {
                  const isCompleted = idx < currentStepIndex;
                  const isActive = idx === currentStepIndex;
                  return (
                    <div
                      key={stepId}
                      className={`h-1.5 rounded-full transition-colors ${
                        isActive
                          ? 'bg-sky-400'
                          : isCompleted
                          ? 'bg-emerald-500'
                          : 'bg-slate-800'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {actionError && (
              <div
                role="alert"
                className="p-3 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}

            {/* STEP 1: MAPPING MODE + SEARCHABLE CHURCH MEMBER PICKER */}
            {wizardStep === 'select_member' && (
              <div className="space-y-4">
                {/* Compact Applicant Info */}
                <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white text-xs truncate">
                      {selectedRequest.applicant_name}
                    </span>
                    <span className="text-slate-400 font-mono shrink-0">
                      {selectedRequest.applicant_phone || 'No phone'}
                    </span>
                  </div>
                  <div className="text-sky-300 font-mono truncate">
                    {selectedRequest.applicant_email}
                  </div>
                  <div className="text-slate-400 truncate">
                    {selectedRequest.village_name || 'No village'} ·{' '}
                    {selectedRequest.date_of_birth || 'No DOB'}
                  </div>
                </div>

                {/* Mapping Mode Toggle */}
                <div className="space-y-1.5">
                  <label className="block text-slate-300 font-semibold">
                    How should this applicant be approved?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSwitchApprovalMode('link_existing')}
                      className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 cursor-pointer ${
                        approvalMode === 'link_existing'
                          ? 'bg-sky-500/15 border-sky-500/50 text-sky-100'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <LinkIcon className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
                      <div>
                        <strong className="block text-white text-xs">
                          Map to Existing Member
                        </strong>
                        <span className="text-[11px] text-slate-400 block mt-0.5">
                          Search member &amp; verify each field one by one
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchApprovalMode('create_new')}
                      className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 cursor-pointer ${
                        approvalMode === 'create_new'
                          ? 'bg-sky-500/15 border-sky-500/50 text-sky-100'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <UserPlus className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                      <div>
                        <strong className="block text-white text-xs">
                          Create New Member
                        </strong>
                        <span className="text-[11px] text-slate-400 block mt-0.5">
                          Skip field steps &amp; confirm new member creation
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Searchable Existing Member Selector */}
                {approvalMode === 'link_existing' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="member-mapping-search"
                        className="text-slate-300 font-semibold"
                      >
                        Search &amp; Select Existing Member <span className="text-red-400">*</span>
                      </label>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {memberSearchResult.matches.length} of {members.length}
                      </span>
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="member-mapping-search"
                        type="text"
                        value={memberSearchQuery}
                        onChange={(e) => setMemberSearchQuery(e.target.value)}
                        placeholder="Search by name, member ID, village, or phone..."
                        className="w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-9 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
                      />
                      {memberSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setMemberSearchQuery('')}
                          aria-label="Clear member search"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div
                      role="listbox"
                      aria-label="Existing church members"
                      className="max-h-[220px] overflow-y-auto border border-slate-800 rounded-xl bg-slate-950 divide-y divide-slate-800/70"
                    >
                      {displayedMemberMatches.length === 0 ? (
                        <div className="p-4 text-center space-y-2">
                          <p className="text-xs text-slate-400">
                            No existing church members match &ldquo;{memberSearchQuery}&rdquo;.
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {memberSearchQuery && (
                              <button
                                type="button"
                                onClick={() => setMemberSearchQuery('')}
                                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium cursor-pointer"
                              >
                                Clear Search
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSwitchApprovalMode('create_new')}
                              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[11px] font-medium cursor-pointer"
                            >
                              Switch to Create New Member
                            </button>
                          </div>
                        </div>
                      ) : (
                        displayedMemberMatches.map((m) => {
                          const isSelected = chosenMemberId === m.id;
                          const isSuggested = suggestedMemberIdSet.has(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => handleSelectExistingMember(m.id)}
                              className={`w-full min-h-[56px] px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-500/15 text-white'
                                  : 'hover:bg-slate-900 text-slate-200'
                              }`}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-xs text-white truncate">
                                    {m.full_name}
                                  </span>
                                  {isSuggested && (
                                    <span className="text-[10px] text-emerald-400 font-medium">
                                      Suggested match
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                                  {m.member_number}
                                  {' · '}
                                  {m.village_name || 'No village'}
                                  {' · '}
                                  {m.contact_phone || 'No phone'}
                                  {' · '}
                                  <span
                                    className={
                                      m.membership_status === 'active'
                                        ? 'text-emerald-400'
                                        : 'text-amber-400'
                                    }
                                  >
                                    {m.membership_status}
                                  </span>
                                </div>
                              </div>

                              <span
                                className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-sky-500 border-sky-400 text-white'
                                    : 'border-slate-700'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3" />}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>

                    {hasMoreMemberMatches && (
                      <p className="text-[11px] text-slate-400">
                        Showing top 100 matches. Refine your search to narrow{' '}
                        {memberSearchResult.matches.length - 100} additional members.
                      </p>
                    )}

                    <div className="text-[11px] text-slate-400">
                      {selectedExistingMember ? (
                        <span className="text-emerald-300 font-medium">
                          Selected: {selectedExistingMember.full_name} (
                          {selectedExistingMember.member_number})
                        </span>
                      ) : (
                        <span>
                          Tap a member row above to continue to step-by-step field verification.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Create-New Duplicate Notice & Direct Summary Explanation */}
                {approvalMode === 'create_new' && (
                  <div className="space-y-3">
                    {duplicateWarning && (
                      <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          <strong>Possible Duplicate Warning:</strong> An existing member shares
                          this name or phone number. Consider switching to{' '}
                          <em>Map to Existing Member</em> above to search and link instead.
                        </span>
                      </div>
                    )}
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-300 leading-relaxed">
                      A new church member number will be issued using the applicant&apos;s submitted
                      profile values. Tap <strong className="text-white">Next</strong> to review
                      and confirm on the summary screen.
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* STEPS 2–6: ONE FIELD PER SCREEN WITH MANDATORY EXPLICIT CHOICE */}
            {isFieldStep(wizardStep) && selectedExistingMember && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="text-[11px] text-slate-400 font-mono truncate">
                    Mapping to {selectedExistingMember.full_name} (
                    {selectedExistingMember.member_number})
                  </div>
                  <h3 className="text-sm font-semibold text-white">
                    {REVIEW_FIELD_META[wizardStep].label}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {REVIEW_FIELD_META[wizardStep].prompt}
                  </p>
                </div>

                {(() => {
                  const vals = getFieldDisplayValues(wizardStep);
                  const currentChoice = choices[wizardStep];

                  return (
                    <div className="space-y-2.5">
                      {/* Option A: Existing Member Value */}
                      <button
                        type="button"
                        aria-pressed={currentChoice === 'existing'}
                        onClick={() => {
                          setChoices({ ...choices, [wizardStep]: 'existing' });
                          setActionError(null);
                        }}
                        className={`w-full min-h-[56px] p-3.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          currentChoice === 'existing'
                            ? 'bg-sky-500/15 border-sky-500 text-white'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <span className="text-[11px] text-slate-400 block">
                            Keep Existing Member Value
                          </span>
                          <span className="text-sm font-semibold text-white block break-words">
                            {vals.existing}
                          </span>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            currentChoice === 'existing'
                              ? 'bg-sky-500 border-sky-400 text-white'
                              : 'border-slate-700'
                          }`}
                        >
                          {currentChoice === 'existing' && <Check className="w-3 h-3" />}
                        </span>
                      </button>

                      {/* Option B: Applicant Submitted Value */}
                      <button
                        type="button"
                        aria-pressed={currentChoice === 'applicant'}
                        onClick={() => {
                          setChoices({ ...choices, [wizardStep]: 'applicant' });
                          setActionError(null);
                        }}
                        className={`w-full min-h-[56px] p-3.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          currentChoice === 'applicant'
                            ? 'bg-sky-500/15 border-sky-500 text-white'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <span className="text-[11px] text-sky-400 block">
                            Use Applicant Submitted Value
                          </span>
                          <span className="text-sm font-semibold text-sky-200 block break-words">
                            {vals.applicant}
                          </span>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            currentChoice === 'applicant'
                              ? 'bg-sky-500 border-sky-400 text-white'
                              : 'border-slate-700'
                          }`}
                        >
                          {currentChoice === 'applicant' && <Check className="w-3 h-3" />}
                        </span>
                      </button>

                      {/* Option C: Custom Value */}
                      <div
                        className={`rounded-xl border transition-colors ${
                          currentChoice === 'custom'
                            ? 'bg-sky-500/10 border-sky-500'
                            : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={currentChoice === 'custom'}
                          onClick={() => {
                            setChoices({ ...choices, [wizardStep]: 'custom' });
                            setActionError(null);
                          }}
                          className="w-full min-h-[52px] p-3.5 text-left flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex items-center gap-2 text-slate-200">
                            <Edit3 className="w-4 h-4 text-amber-400 shrink-0" />
                            <span className="font-semibold text-xs">Enter Custom Correction</span>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                              currentChoice === 'custom'
                                ? 'bg-sky-500 border-sky-400 text-white'
                                : 'border-slate-700'
                            }`}
                          >
                            {currentChoice === 'custom' && <Check className="w-3 h-3" />}
                          </span>
                        </button>

                        {currentChoice === 'custom' && (
                          <div className="px-3.5 pb-3.5 pt-0">
                            {wizardStep === 'fullName' && (
                              <input
                                type="text"
                                value={customValues.fullName}
                                onChange={(e) =>
                                  setCustomValues({ ...customValues, fullName: e.target.value })
                                }
                                placeholder="Enter corrected full name"
                                className="w-full min-h-[44px] bg-slate-900 border border-slate-700 text-xs rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
                              />
                            )}
                            {wizardStep === 'dateOfBirth' && (
                              <input
                                type="date"
                                value={customValues.dateOfBirth}
                                onChange={(e) =>
                                  setCustomValues({ ...customValues, dateOfBirth: e.target.value })
                                }
                                className="w-full min-h-[44px] bg-slate-900 border border-slate-700 text-xs rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
                              />
                            )}
                            {wizardStep === 'phone' && (
                              <input
                                type="tel"
                                value={customValues.phone}
                                onChange={(e) =>
                                  setCustomValues({ ...customValues, phone: e.target.value })
                                }
                                placeholder="Enter 10-digit mobile number"
                                className="w-full min-h-[44px] bg-slate-900 border border-slate-700 text-xs rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
                              />
                            )}
                            {wizardStep === 'villageName' && (
                              <VillageCityInput
                                value={customValues.villageName}
                                onChange={(val) =>
                                  setCustomValues({ ...customValues, villageName: val })
                                }
                                suggestions={villageOptions}
                                onAddNewVillage={(newVillage) =>
                                  setCustomVillages((prev) =>
                                    buildVillageSuggestions([...prev, newVillage])
                                  )
                                }
                                placeholder="Select or add village..."
                              />
                            )}
                            {wizardStep === 'gender' && (
                              <select
                                value={customValues.gender}
                                onChange={(e) =>
                                  setCustomValues({ ...customValues, gender: e.target.value })
                                }
                                className="w-full min-h-[44px] bg-slate-900 border border-slate-700 text-xs rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
                              >
                                <option value="">-- Choose Gender --</option>
                                <option value="male">Male</option>
                                <option value="female">Female</option>
                                <option value="other">Other</option>
                                <option value="prefer_not_to_say">Prefer not to say</option>
                              </select>
                            )}
                          </div>
                        )}
                      </div>

                      {!currentChoice && (
                        <p className="text-[11px] text-amber-300/90 pt-1">
                          Select one option above to unlock the Next button.
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* FINAL SUMMARY & CONFIRMATION STEP */}
            {wizardStep === 'summary' && (
              <div className="space-y-4">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1">
                  <span className="text-[11px] text-slate-400 block">Approval Target</span>
                  {approvalMode === 'link_existing' && selectedExistingMember ? (
                    <div className="text-xs font-semibold text-white">
                      Linking to {selectedExistingMember.full_name} (
                      <span className="font-mono text-sky-300">
                        {selectedExistingMember.member_number}
                      </span>
                      )
                    </div>
                  ) : (
                    <div className="text-xs font-semibold text-emerald-300">
                      Creating Brand-New Church Member Record
                    </div>
                  )}
                </div>

                {duplicateWarning && (
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      A member with a matching name or phone number already exists in this church.
                      Use <strong>Back</strong> if you prefer to map to that existing member.
                    </span>
                  </div>
                )}

                <div className="border border-slate-800 rounded-xl bg-slate-950 divide-y divide-slate-800/80">
                  {REVIEW_FIELD_ORDER.map((fieldKey) => {
                    const meta = REVIEW_FIELD_META[fieldKey];
                    const vals = getFieldDisplayValues(fieldKey);
                    const pickedChoice = choices[fieldKey];
                    const sourceLabel =
                      approvalMode === 'create_new'
                        ? 'Applicant'
                        : pickedChoice === 'existing'
                        ? 'Existing'
                        : pickedChoice === 'custom'
                        ? 'Custom'
                        : 'Applicant';

                    return (
                      <div
                        key={fieldKey}
                        className="p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400">
                            {meta.label} · <span className="text-sky-400">{sourceLabel}</span>
                          </div>
                          <div className="text-xs font-semibold text-emerald-300 break-words mt-0.5">
                            {vals.final}
                          </div>
                        </div>

                        {approvalMode === 'link_existing' && (
                          <button
                            type="button"
                            onClick={() => {
                              setActionError(null);
                              setWizardStep(fieldKey);
                            }}
                            className="min-h-[36px] px-2.5 py-1 text-[11px] text-sky-400 hover:text-sky-300 hover:bg-slate-900 rounded-lg font-medium shrink-0 cursor-pointer"
                          >
                            Change
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-300 text-[11px] leading-relaxed">
                  Approval links this verified Google account (
                  <code className="font-mono text-emerald-200">
                    {selectedRequest.applicant_email}
                  </code>
                  ) and grants <strong>Member</strong> role access.
                </div>
              </div>
            )}

            {/* STICKY THUMB-FRIENDLY WIZARD NAVIGATION FOOTER */}
            <div className="flex items-center justify-between gap-2.5 pt-3 border-t border-slate-800 sticky bottom-0 bg-slate-900">
              {currentStepIndex === 0 ? (
                <button
                  type="button"
                  onClick={() => setIsApproveModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePrevStep}
                  className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
              )}

              {wizardStep !== 'summary' ? (
                <button
                  type="button"
                  onClick={handleNextStep}
                  disabled={!canAdvanceFromCurrentStep}
                  className={`min-h-[44px] px-5 py-2 font-semibold rounded-xl transition-colors flex items-center gap-1.5 ${
                    canAdvanceFromCurrentStep
                      ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-600/20 cursor-pointer'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <span>
                    {approvalMode === 'create_new' && wizardStep === 'select_member'
                      ? 'Continue to Summary'
                      : 'Next'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting || !areAllLinkChoicesSelected}
                  className="min-h-[44px] px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold rounded-xl transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Approving & Linking...'
                      : approvalMode === 'create_new'
                      ? 'Create Member & Approve'
                      : 'Confirm Approval & Link'}
                  </span>
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}

      {/* RETURN FOR CORRECTION MODAL */}
      <ReasonModal
        isOpen={isReturnModalOpen}
        onClose={() => {
          setIsReturnModalOpen(false);
          setReturnTargetRequest(null);
        }}
        onConfirm={handleConfirmReturnForCorrection}
        title="Return Application for Correction"
        description="Please specify the exact corrections required (e.g. invalid date of birth, missing village locality, mismatch with existing records). The applicant will see this message upon their next login."
        confirmLabel="Return for Correction"
        isDestructive={false}
        isLoading={isSubmitting}
      />

      {/* REJECT MODAL */}
      <ReasonModal
        isOpen={isRejectModalOpen}
        onClose={() => {
          setIsRejectModalOpen(false);
          setRejectTargetRequest(null);
        }}
        onConfirm={handleConfirmReject}
        title="Reject Access Request"
        description="Please provide an audit reason for rejecting this member access application."
        confirmLabel="Reject Application"
        isDestructive={true}
        isLoading={isSubmitting}
      />
    </div>
  );
};
