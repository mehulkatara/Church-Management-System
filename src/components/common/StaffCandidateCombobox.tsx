import React, { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import {
  buildProfileSearchOrFilter,
  filterStaffCandidates,
  sanitizeMemberSearchQuery,
  type StaffCandidateOption,
} from '../../lib/domain-logic';
import { Search, X, ChevronDown, Loader2, AlertCircle, UserCheck } from 'lucide-react';

interface StaffCandidateComboboxProps {
  churchId: string;
  source: 'member' | 'profile';
  selectedCandidate: StaffCandidateOption | null;
  onSelectCandidate: (candidate: StaffCandidateOption) => void;
  onClearCandidate: () => void;
  previewCandidates?: StaffCandidateOption[];
  isPreviewMode?: boolean;
  disabled?: boolean;
  inputId?: string;
  onFallbackNotice?: (message: string) => void;
}

function isMissingSearchRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as Record<string, unknown>;
  const code = String(record.code || '');
  const message = String(record.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    message.includes('could not find the function') ||
    message.includes('does not exist')
  );
}

export const StaffCandidateCombobox: React.FC<StaffCandidateComboboxProps> = ({
  churchId,
  source,
  selectedCandidate,
  onSelectCandidate,
  onClearCandidate,
  previewCandidates = [],
  isPreviewMode = false,
  disabled = false,
  inputId = 'staff-candidate-combobox-input',
  onFallbackNotice,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState<StaffCandidateOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const requestCounterRef = useRef(0);
  const hasLoadedInitialRef = useRef(false);

  const runFallbackSearch = useCallback(
    async (queryText: string): Promise<StaffCandidateOption[]> => {
      if (!supabase) return [];

      if (source === 'profile') {
        let query = supabase
          .from('profiles')
          .select('id, full_name, email, phone');

        const orFilter = buildProfileSearchOrFilter(queryText);
        if (orFilter) {
          query = query.or(orFilter);
        }

        const { data, error } = await query
          .order('full_name', { ascending: true })
          .limit(25);

        if (error) throw error;

        return ((data as Array<{
          id: string;
          full_name: string | null;
          email: string | null;
          phone: string | null;
        }>) || []).map((row) => ({
          user_id: row.id,
          full_name: row.full_name?.trim() || row.email || 'User',
          email: row.email || '',
          phone: row.phone || null,
          member_id: null,
          member_number: null,
          village_name: null,
          membership_status: null,
          collector_status: null,
          analytics_status: null,
        }));
      }

      // Fallback for church members when search_church_staff_candidates RPC is not yet migrated
      const cleanQuery = sanitizeMemberSearchQuery(queryText);
      const { data: linksData, error: linksError } = await supabase
        .from('member_account_links')
        .select('user_id, member_id')
        .eq('church_id', churchId)
        .limit(300);

      if (linksError) throw linksError;

      const links = (linksData as Array<{ user_id: string; member_id: string }>) || [];
      if (links.length === 0) return [];

      const memberIds = Array.from(new Set(links.map((l) => l.member_id)));
      const userIds = Array.from(new Set(links.map((l) => l.user_id)));

      const [{ data: membersData }, { data: profilesData }, { data: staffAccessData }] =
        await Promise.all([
          supabase
            .from('members')
            .select('id, member_number, full_name, contact_phone, village_name, membership_status')
            .in('id', memberIds)
            .eq('church_id', churchId)
            .eq('membership_status', 'active'),
          supabase
            .from('profiles')
            .select('id, full_name, email, phone')
            .in('id', userIds),
          supabase
            .from('church_access')
            .select('user_id, role, status')
            .eq('church_id', churchId)
            .in('role', ['collector', 'analytics'])
            .in('user_id', userIds),
        ]);

      const memberById = new Map(
        ((membersData as Array<{
          id: string;
          member_number: string;
          full_name: string;
          contact_phone: string | null;
          village_name: string | null;
          membership_status: string;
        }>) || []).map((m) => [m.id, m])
      );
      const profileById = new Map(
        ((profilesData as Array<{
          id: string;
          full_name: string;
          email: string;
          phone: string | null;
        }>) || []).map((p) => [p.id, p])
      );
      const collectorByUserId = new Map<string, 'approved' | 'suspended'>();
      const analyticsByUserId = new Map<string, 'approved' | 'suspended'>();
      for (const row of ((staffAccessData as Array<{
        user_id: string;
        role: string;
        status: 'approved' | 'suspended';
      }>) || [])) {
        if (row.role === 'collector') {
          collectorByUserId.set(row.user_id, row.status);
        } else if (row.role === 'analytics') {
          analyticsByUserId.set(row.user_id, row.status);
        }
      }

      const merged: StaffCandidateOption[] = [];
      for (const link of links) {
        const mem = memberById.get(link.member_id);
        const prof = profileById.get(link.user_id);
        if (!mem || !prof) continue;
        merged.push({
          user_id: link.user_id,
          full_name: mem.full_name || prof.full_name,
          email: prof.email || '',
          phone: mem.contact_phone || prof.phone || null,
          member_id: mem.id,
          member_number: mem.member_number,
          village_name: mem.village_name,
          membership_status: mem.membership_status,
          collector_status: collectorByUserId.get(link.user_id) || null,
          analytics_status: analyticsByUserId.get(link.user_id) || null,
        });
      }

      merged.sort((a, b) => a.full_name.localeCompare(b.full_name));
      return filterStaffCandidates(merged, cleanQuery || queryText, 25);
    },
    [churchId, source]
  );

  const fetchCandidates = useCallback(
    async (queryText: string) => {
      const requestId = ++requestCounterRef.current;

      if (isPreviewMode) {
        const filtered = filterStaffCandidates(previewCandidates, queryText, 25);
        setResults(filtered);
        setHighlightedIndex(0);
        setSearchError(null);
        setIsSearching(false);
        if (!queryText.trim()) {
          hasLoadedInitialRef.current = true;
        }
        return;
      }

      if (!supabase || !churchId) {
        setResults([]);
        setIsSearching(false);
        return;
      }

      setIsSearching(true);
      setSearchError(null);

      try {
        const { data, error } = await supabase.rpc('search_church_staff_candidates', {
          p_church_id: churchId,
          p_source: source,
          p_query: queryText,
          p_limit: 25,
        });

        if (requestId !== requestCounterRef.current) return;

        if (error) {
          if (isMissingSearchRpcError(error)) {
            onFallbackNotice?.(
              'Apply the updated Supabase migration SQL to enable indexed server-side candidate search.'
            );
            const fallbackRows = await runFallbackSearch(queryText);
            if (requestId !== requestCounterRef.current) return;
            setResults(fallbackRows);
            setHighlightedIndex(0);
            if (!queryText.trim()) {
              hasLoadedInitialRef.current = true;
            }
            return;
          }

          setSearchError(error.message || 'Unable to search users.');
          setResults([]);
          return;
        }

        const parsed = Array.isArray(data) ? (data as StaffCandidateOption[]) : [];
        setResults(parsed);
        setHighlightedIndex(0);
        if (!queryText.trim()) {
          hasLoadedInitialRef.current = true;
        }
      } catch (err: unknown) {
        if (requestId !== requestCounterRef.current) return;
        setSearchError(err instanceof Error ? err.message : 'Unable to search users.');
        setResults([]);
      } finally {
        if (requestId === requestCounterRef.current) {
          setIsSearching(false);
        }
      }
    },
    [churchId, source, isPreviewMode, previewCandidates, runFallbackSearch, onFallbackNotice]
  );

  // Reset search state whenever church or source switches
  useEffect(() => {
    requestCounterRef.current += 1;
    hasLoadedInitialRef.current = false;
    setSearchTerm('');
    setResults([]);
    setIsOpen(false);
    setSearchError(null);
    setHighlightedIndex(0);
  }, [churchId, source]);

  // Debounced live search as user types
  useEffect(() => {
    if (!isOpen || selectedCandidate) return;

    const trimmed = searchTerm.trim();
    if (!trimmed) {
      if (!hasLoadedInitialRef.current) {
        void fetchCandidates('');
      }
      return;
    }

    const timer = setTimeout(() => {
      void fetchCandidates(trimmed);
    }, 180);

    return () => clearTimeout(timer);
  }, [searchTerm, isOpen, selectedCandidate, fetchCandidates]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  // Keep keyboard-highlighted option visible inside the scrollable list
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeItem = listRef.current.children[highlightedIndex] as HTMLElement | undefined;
    if (activeItem) {
      activeItem.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const handleOpenOnFocus = () => {
    if (disabled || selectedCandidate) return;
    setIsOpen(true);
    if (!searchTerm.trim() && (!hasLoadedInitialRef.current || results.length === 0)) {
      void fetchCandidates('');
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = e.target.value;
    setSearchTerm(nextValue);
    setHighlightedIndex(0);
    if (!isOpen) {
      setIsOpen(true);
    }
    if (!nextValue.trim()) {
      void fetchCandidates('');
    }
  };

  const handlePickCandidate = (candidate: StaffCandidateOption) => {
    onSelectCandidate(candidate);
    setSearchTerm('');
    setIsOpen(false);
    setSearchError(null);
  };

  const handleClearSelection = () => {
    onClearCandidate();
    setSearchTerm('');
    setSearchError(null);
    setHighlightedIndex(0);
    setIsOpen(true);
    void fetchCandidates('');
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        if (!results.length) {
          void fetchCandidates(searchTerm.trim());
        }
        return;
      }
      if (results.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % results.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (results.length > 0) {
        setHighlightedIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      }
      return;
    }

    if (e.key === 'Enter' && isOpen) {
      if (results.length > 0 && highlightedIndex >= 0 && highlightedIndex < results.length) {
        e.preventDefault();
        handlePickCandidate(results[highlightedIndex]);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
      return;
    }

    if (e.key === 'Tab') {
      setIsOpen(false);
    }
  };

  const listboxId = `${inputId}-listbox`;
  const placeholder =
    source === 'member'
      ? 'Type name, email, phone, or member #...'
      : 'Type user name, email, or phone number...';

  if (selectedCandidate) {
    return (
      <div
        ref={containerRef}
        className="w-full bg-slate-950 border border-sky-500/50 rounded-xl px-3.5 py-2.5 min-h-[46px] flex items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <UserCheck className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {selectedCandidate.full_name}
              </p>
              {selectedCandidate.collector_status === 'approved' && (
                <span className="text-[11px] text-sky-400 shrink-0">
                  &middot; Already Collector
                </span>
              )}
              {selectedCandidate.collector_status === 'suspended' && (
                <span className="text-[11px] text-amber-400 shrink-0">
                  &middot; Suspended Collector
                </span>
              )}
              {selectedCandidate.analytics_status === 'approved' && (
                <span className="text-[11px] text-indigo-400 shrink-0">
                  &middot; Already Analytics
                </span>
              )}
              {selectedCandidate.analytics_status === 'suspended' && (
                <span className="text-[11px] text-amber-400 shrink-0">
                  &middot; Suspended Analytics
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 flex items-center gap-1.5 truncate mt-0.5">
              {selectedCandidate.member_number && (
                <>
                  <span className="font-mono tabular-nums text-sky-300 shrink-0">
                    {selectedCandidate.member_number}
                  </span>
                  <span aria-hidden="true">&middot;</span>
                </>
              )}
              <span className="truncate">{selectedCandidate.email || 'No email'}</span>
              {selectedCandidate.phone && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span className="font-mono tabular-nums shrink-0">
                    {selectedCandidate.phone}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleClearSelection}
          disabled={disabled}
          aria-label={`Clear selected user ${selectedCandidate.full_name}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-slate-600 transition-colors shrink-0 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Clear</span>
        </button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 text-slate-500 absolute left-3.5 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && results[highlightedIndex]
              ? `${listboxId}-option-${results[highlightedIndex].user_id}`
              : undefined
          }
          autoComplete="off"
          disabled={disabled}
          value={searchTerm}
          onFocus={handleOpenOnFocus}
          onClick={handleOpenOnFocus}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-10 pr-16 py-2.5 min-h-[44px] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus-visible:ring-2 focus-visible:ring-sky-500/40 disabled:opacity-50 disabled:cursor-not-allowed"
        />

        <div className="absolute right-2.5 flex items-center gap-1">
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setHighlightedIndex(0);
                setIsOpen(true);
                void fetchCandidates('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search text"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {isSearching ? (
            <Loader2
              className="w-4 h-4 text-sky-400 animate-spin mr-1"
              aria-label="Searching users"
            />
          ) : (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                if (disabled) return;
                const nextOpen = !isOpen;
                setIsOpen(nextOpen);
                if (nextOpen) {
                  inputRef.current?.focus();
                  if (!results.length && !searchTerm.trim()) {
                    void fetchCandidates('');
                  }
                }
              }}
              aria-label={isOpen ? 'Close user suggestions' : 'Open user suggestions'}
              className="p-1 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-150 ${
                  isOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="mt-1.5 bg-slate-950 border border-slate-700 rounded-xl shadow-xl overflow-hidden">
          {searchError ? (
            <div className="p-3.5 flex items-center justify-between gap-3 text-xs text-red-300">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{searchError}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchCandidates(searchTerm.trim())}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : isSearching && results.length === 0 ? (
            <div className="px-4 py-3.5 text-xs text-slate-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" aria-hidden="true" />
              <span>
                {source === 'member'
                  ? 'Searching active church members...'
                  : 'Searching user accounts...'}
              </span>
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-4 text-xs text-slate-400 flex items-center justify-between gap-3">
              <span>
                {searchTerm.trim()
                  ? `No matching ${source === 'member' ? 'members' : 'accounts'} found for "${searchTerm.trim()}".`
                  : source === 'member'
                  ? 'No active linked church members found.'
                  : 'No registered user accounts found.'}
              </span>
              {searchTerm.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    void fetchCandidates('');
                    inputRef.current?.focus();
                  }}
                  className="text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            <ul
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={source === 'member' ? 'Church member matches' : 'User account matches'}
              className="max-h-56 overflow-y-auto divide-y divide-slate-800/80"
            >
              {results.map((candidate, index) => {
                const isHighlighted = index === highlightedIndex;
                return (
                  <li
                    key={candidate.user_id}
                    id={`${listboxId}-option-${candidate.user_id}`}
                    role="option"
                    aria-selected={isHighlighted}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePickCandidate(candidate);
                    }}
                    className={`px-3.5 py-2.5 min-h-[44px] flex items-center justify-between gap-3 cursor-pointer transition-colors duration-100 ${
                      isHighlighted
                        ? 'bg-sky-500/15 text-white'
                        : 'text-slate-200 hover:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-white truncate">
                          {candidate.full_name}
                        </span>
                        {candidate.collector_status === 'approved' && (
                          <span className="text-[11px] text-sky-400 shrink-0">
                            &middot; Already Collector
                          </span>
                        )}
                        {candidate.collector_status === 'suspended' && (
                          <span className="text-[11px] text-amber-400 shrink-0">
                            &middot; Suspended Collector
                          </span>
                        )}
                        {candidate.analytics_status === 'approved' && (
                          <span className="text-[11px] text-indigo-400 shrink-0">
                            &middot; Already Analytics
                          </span>
                        )}
                        {candidate.analytics_status === 'suspended' && (
                          <span className="text-[11px] text-amber-400 shrink-0">
                            &middot; Suspended Analytics
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 flex items-center gap-1.5 truncate mt-0.5">
                        {candidate.member_number && (
                          <>
                            <span className="font-mono tabular-nums text-sky-300 shrink-0">
                              {candidate.member_number}
                            </span>
                            <span aria-hidden="true">&middot;</span>
                          </>
                        )}
                        <span className="truncate">{candidate.email || 'No email'}</span>
                        {candidate.phone && (
                          <>
                            <span aria-hidden="true">&middot;</span>
                            <span className="font-mono tabular-nums shrink-0">
                              {candidate.phone}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {results.length > 0 && (
            <div className="px-3.5 py-1.5 bg-slate-900/90 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                {isSearching
                  ? 'Updating matches...'
                  : `Showing top ${results.length} match${results.length === 1 ? '' : 'es'}`}
              </span>
              <span className="hidden sm:inline">Use &uarr; &darr; and Enter to select</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
