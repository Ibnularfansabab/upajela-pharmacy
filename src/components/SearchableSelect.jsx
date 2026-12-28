import React, { useEffect, useMemo, useRef, useState } from 'react';

export default function SearchableSelect({
  id,
  value = '',
  options = [],
  onChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Type to search...',
  disabled = false,
  topAction = null,
  emptyMessage = 'No matching results found.',
  className = '',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const triggerRef = useRef(null);

  const normalizedOptions = useMemo(() => {
    return (Array.isArray(options) ? options : []).map((opt) => {
      if (opt && typeof opt === 'object') {
        return {
          value: String(opt.value ?? ''),
          label: String(opt.label ?? opt.value ?? ''),
        };
      }
      const str = String(opt ?? '');
      return { value: str, label: str };
    });
  }, [options]);

  const selectedOption = useMemo(
    () => normalizedOptions.find((opt) => opt.value === String(value ?? '')) || null,
    [normalizedOptions, value]
  );

  const filteredOptions = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    if (!cleanQuery) return normalizedOptions;
    const prefix = [];
    const contains = [];
    normalizedOptions.forEach((opt) => {
      const lower = opt.label.toLowerCase();
      if (lower.startsWith(cleanQuery)) prefix.push(opt);
      else if (lower.includes(cleanQuery)) contains.push(opt);
    });
    return [...prefix, ...contains];
  }, [normalizedOptions, query]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setHighlightedIndex(0);
      const frame = requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  const handleSelectOption = (optValue) => {
    onChange?.(optValue);
    setIsOpen(false);
    setQuery('');
  };

  const handleTriggerClick = () => {
    if (disabled) return;
    setIsOpen((prev) => {
      if (prev) setQuery('');
      return !prev;
    });
  };

  const handleTriggerKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setIsOpen(true);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setQuery(e.key);
      setIsOpen(true);
    }
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setQuery('');
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        const chosen = filteredOptions[Math.min(highlightedIndex, filteredOptions.length - 1)];
        if (chosen) handleSelectOption(chosen.value);
      }
    }
  };

  return (
    <div ref={containerRef} className={`searchable-select ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        className={`form-control searchable-select-trigger ${isOpen ? 'is-open' : ''}`}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className={selectedOption ? 'searchable-select-value' : 'searchable-select-placeholder'}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="searchable-select-chevron" aria-hidden="true">
          {isOpen ? '▲' : '▼'}
        </span>
      </button>

      {isOpen && !disabled && (
        <div className="searchable-select-dropdown" role="listbox" aria-labelledby={id}>
          <div className="searchable-select-search-wrap">
            <input
              ref={searchInputRef}
              type="text"
              className="form-control searchable-select-search"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              autoComplete="off"
            />
          </div>

          {topAction && (
            <button
              type="button"
              className="searchable-select-top-action"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const typed = query.trim();
                setIsOpen(false);
                setQuery('');
                topAction.onClick?.(typed);
              }}
            >
              {topAction.label}
            </button>
          )}

          <div className="searchable-select-options">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === String(value ?? '');
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`searchable-select-option ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectOption(opt.value)}
                  >
                    <span>{opt.label}</span>
                    {isSelected && <span className="searchable-select-check">✓</span>}
                  </button>
                );
              })
            ) : (
              <div className="searchable-select-empty">{emptyMessage}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
