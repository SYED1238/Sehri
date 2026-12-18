import React, { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { OTHER_OPTION_LABEL } from '../../../utils/studentUtils';

export function SearchableOptionPicker({
  id,
  label,
  options,
  value,
  onChange,
  placeholder = 'Search options...',
  required = false,
  error = '',
  alwaysShowOther = true,
}) {
  const [query, setQuery] = useState('');

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const matches = options.filter((opt) => opt.toLowerCase().includes(q));
    if (
      alwaysShowOther &&
      options.includes(OTHER_OPTION_LABEL) &&
      !matches.includes(OTHER_OPTION_LABEL)
    ) {
      return [...matches, OTHER_OPTION_LABEL];
    }
    return matches;
  }, [options, query, alwaysShowOther]);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-bold text-[#24211E]">
          {label}
          {required ? ' *' : ''}
        </label>
        <span className="text-[11px] font-semibold text-[#82786F] tabular-nums">
          {filteredOptions.length} of {options.length}
        </span>
      </div>

      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-[16px] border border-[#E66B50]/45 bg-[#FFF4F1] px-3.5 py-2 text-xs">
          <div className="min-w-0">
            <span className="text-[10px] font-extrabold tracking-[0.1em] text-[#B64D36] uppercase">
              Selected
            </span>
            <p className="truncate font-bold text-[#191817]">{value}</p>
          </div>
          <button
            type="button"
            onClick={() => onChange('')}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-white text-[#5C544D] transition hover:text-[#191817]"
            aria-label="Clear selection"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
        <input
          id={id}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="fb-input py-2.5 pr-9 pl-10 text-xs sm:text-sm"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#82786F] hover:bg-[#EDE5D8] hover:text-[#191817]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div
        role="listbox"
        aria-label={label}
        className="max-h-56 space-y-1.5 overflow-y-auto rounded-[18px] border border-[#DFD5C5] bg-[#FFFFFF] p-2"
      >
        {filteredOptions.map((opt) => {
          const active = value === opt;
          const isOther = opt === OTHER_OPTION_LABEL;
          return (
            <button
              key={opt}
              type="button"
              role="option"
              aria-selected={active}
              onClick={() => onChange(opt)}
              className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[14px] border px-3 py-2.5 text-left text-xs font-semibold transition ${
                active
                  ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : isOther
                    ? 'border-dashed border-[#E66B50]/50 bg-[#FFF8F5] text-[#B64D36] hover:bg-[#FFF2EE]'
                    : 'border-transparent bg-[#F5F0E7]/65 text-[#24211E] hover:border-[#DFD5C5] hover:bg-[#EDE5D8]/70'
              }`}
            >
              <span className="min-w-0 leading-snug">{opt}</span>
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  active
                    ? 'border-[#E66B50] bg-[#E66B50] text-[#FAF7F1]'
                    : 'border-[#DFD5C5] bg-white'
                }`}
              >
                {active ? <Check className="h-3 w-3" /> : null}
              </span>
            </button>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="text-xs font-semibold text-[#B64D36]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
