import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { DonationCategory } from '../../types/database';
import { filterDonationCategories } from '../../lib/domain-logic';
import { Search, X, ChevronDown, Tag, Check } from 'lucide-react';

interface CategorySearchComboboxProps {
  categories: DonationCategory[];
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  disabled?: boolean;
  isLoading?: boolean;
  inputId?: string;
}

export const CategorySearchCombobox: React.FC<CategorySearchComboboxProps> = ({
  categories,
  selectedCategoryId,
  onSelectCategory,
  disabled = false,
  isLoading = false,
  inputId = 'donation-category',
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );

  const filteredCategories = useMemo(
    () => filterDonationCategories(categories, searchTerm),
    [categories, searchTerm]
  );

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchTerm, categories]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setSearchTerm('');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  // Keep keyboard-highlighted row visible
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeItem = listRef.current.children[highlightedIndex] as
      | HTMLElement
      | undefined;
    if (activeItem) {
      activeItem.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const handleOpenSearch = () => {
    if (disabled || isLoading) return;
    setSearchTerm('');
    setIsOpen(true);
    if (selectedCategory) {
      const idx = categories.findIndex((c) => c.id === selectedCategory.id);
      setHighlightedIndex(idx >= 0 ? idx : 0);
    } else {
      setHighlightedIndex(0);
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handlePickCategory = (category: DonationCategory) => {
    onSelectCategory(category.id);
    setSearchTerm('');
    setIsOpen(false);
  };

  const handleClearToSearch = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || isLoading) return;
    onSelectCategory('');
    setSearchTerm('');
    setHighlightedIndex(0);
    setIsOpen(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled || isLoading) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (filteredCategories.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredCategories.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (filteredCategories.length > 0) {
        setHighlightedIndex((prev) =>
          prev <= 0 ? filteredCategories.length - 1 : prev - 1
        );
      }
      return;
    }

    if (e.key === 'Enter' && isOpen) {
      if (
        filteredCategories.length > 0 &&
        highlightedIndex >= 0 &&
        highlightedIndex < filteredCategories.length
      ) {
        e.preventDefault();
        handlePickCategory(filteredCategories[highlightedIndex]);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setSearchTerm('');
      }
      return;
    }

    if (e.key === 'Tab') {
      setIsOpen(false);
      setSearchTerm('');
    }
  };

  const listboxId = `${inputId}-listbox`;

  if (selectedCategory && !isOpen) {
    return (
      <div ref={containerRef} className="relative">
        <div
          role="button"
          tabIndex={disabled || isLoading ? -1 : 0}
          aria-haspopup="listbox"
          aria-expanded={false}
          onClick={handleOpenSearch}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
              e.preventDefault();
              handleOpenSearch();
            }
          }}
          className={`w-full bg-slate-950 border border-slate-700 hover:border-sky-500/70 focus:outline-none focus:border-sky-500 rounded-xl px-3.5 py-2 min-h-[42px] flex items-center justify-between gap-2 transition-colors ${
            disabled || isLoading ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Tag className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-sm text-white font-medium truncate">
              {selectedCategory.name}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!disabled && !isLoading && (
              <button
                type="button"
                onClick={handleClearToSearch}
                aria-label={`Clear selected category ${selectedCategory.name}`}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronDown className="w-4 h-4 text-slate-400" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 pointer-events-none" />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && filteredCategories[highlightedIndex]
              ? `${listboxId}-option-${filteredCategories[highlightedIndex].id}`
              : undefined
          }
          value={searchTerm}
          onFocus={() => {
            if (!disabled && !isLoading) setIsOpen(true);
          }}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          disabled={disabled || isLoading}
          autoComplete="off"
          placeholder={
            isLoading ? 'Loading categories...' : 'Type to search category...'
          }
          className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-9 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 disabled:opacity-60"
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || isLoading}
          onClick={() => {
            if (isOpen) {
              setIsOpen(false);
              setSearchTerm('');
            } else {
              handleOpenSearch();
            }
          }}
          aria-label={isOpen ? 'Close category list' : 'Open category list'}
          className="absolute right-2.5 p-1 text-slate-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {isOpen && (
        <div className="absolute z-40 mt-1.5 w-full bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
          {filteredCategories.length === 0 ? (
            <div className="p-4 text-xs text-slate-400 text-center">
              {categories.length === 0
                ? 'No active donation categories found for this church.'
                : `No category found matching "${searchTerm.trim()}".`}
            </div>
          ) : (
            <ul
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label="Donation categories"
              className="max-h-60 overflow-y-auto divide-y divide-slate-800/70"
            >
              {filteredCategories.map((cat, index) => {
                const isHighlighted = index === highlightedIndex;
                const isSelected = cat.id === selectedCategoryId;
                return (
                  <li
                    key={cat.id}
                    id={`${listboxId}-option-${cat.id}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePickCategory(cat);
                    }}
                    className={`px-3.5 py-2.5 cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                      isHighlighted
                        ? 'bg-sky-500/15 text-white'
                        : 'hover:bg-slate-800/60 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {cat.name}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="px-3.5 py-2 bg-slate-950/90 border-t border-slate-800 text-[10px] text-slate-500 flex items-center justify-between gap-2">
            <span>
              {filteredCategories.length} of {categories.length}{' '}
              {categories.length === 1 ? 'category' : 'categories'}
            </span>
            <span className="font-mono">Enter to select</span>
          </div>
        </div>
      )}
    </div>
  );
};
