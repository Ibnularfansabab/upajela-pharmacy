import React, { useEffect, useMemo, useRef, useState } from 'react';
import { filterSuggestions } from '../utils/suggestionUtils';

export default function AutocompleteField({
  as = 'input',
  id,
  name,
  className = 'form-control',
  placeholder,
  value = '',
  onChange,
  onSelectSuggestion,
  suggestions = [],
  suggestionHeader = 'Previous suggestions',
  maxSuggestions = 8,
  required = false,
  disabled = false,
  readOnly = false,
  rows = 2,
  type = 'text',
  autoFocus = false,
  list,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapperRef = useRef(null);

  const visibleSuggestions = useMemo(
    () => (readOnly || disabled ? [] : filterSuggestions(suggestions, value, maxSuggestions)),
    [suggestions, value, maxSuggestions, readOnly, disabled]
  );

  useEffect(() => {
    setActiveIndex(-1);
  }, [value, visibleSuggestions.length]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const applySuggestion = (chosenValue) => {
    if (onSelectSuggestion) {
      onSelectSuggestion(chosenValue);
    } else if (onChange) {
      onChange({ target: { name, id, value: chosenValue } });
    }
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e) => {
    if (!isOpen || visibleSuggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleSuggestions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? visibleSuggestions.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      const chosen = visibleSuggestions[activeIndex];
      if (chosen) applySuggestion(chosen);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const sharedProps = {
    id,
    name,
    className,
    placeholder,
    value,
    required,
    disabled,
    readOnly,
    autoFocus,
    autoComplete: 'off',
    list,
    onFocus: () => {
      if (!readOnly && !disabled) setIsOpen(true);
    },
    onChange: (e) => {
      setIsOpen(true);
      onChange?.(e);
    },
    onKeyDown: handleKeyDown,
  };

  return (
    <div ref={wrapperRef} className="autocomplete-field">
      {as === 'textarea' ? (
        <textarea {...sharedProps} rows={rows} />
      ) : (
        <input {...sharedProps} type={type} />
      )}

      {isOpen && visibleSuggestions.length > 0 && (
        <div className="autocomplete-dropdown" role="listbox">
          <div className="autocomplete-header">{suggestionHeader}</div>
          <div className="autocomplete-options">
            {visibleSuggestions.map((item, idx) => (
              <button
                key={item}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`autocomplete-option ${idx === activeIndex ? 'is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applySuggestion(item);
                }}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
