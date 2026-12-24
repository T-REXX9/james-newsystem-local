import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SearchableSelectOption {
    value: string;
    label: string;
    keywords?: string[];
    /** Second line under the label. */
    description?: string;
    image?: string | null;
}

interface SearchableSelectProps {
    value: string;
    options: SearchableSelectOption[];
    onChange: (value: string) => void;
    onSearch?: (query: string) => void;
    loading?: boolean;
    placeholder?: string;
    searchPlaceholder?: string;
    disabled?: boolean;
    className?: string;
    buttonClassName?: string;
    searchInputClassName?: string;
    dropdownClassName?: string;
    inputOnly?: boolean;
    inputOnlyDropdown?: boolean;
    emptyMessage?: string;
    inputValue?: string;
    onInputChange?: (value: string) => void;
    onInputKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
    autoFocus?: boolean;
    inputAriaLabel?: string;
    /** Id of a visible label; the button is named "<label> <selected value>". */
    ariaLabelledBy?: string;
    /** Raise above modals that sit higher than the default 9999 layer. */
    dropdownZIndex?: number;
}

const SearchableSelect: React.FC<SearchableSelectProps> = ({
    value,
    options,
    onChange,
    onSearch,
    loading = false,
    placeholder = 'Select an option',
    searchPlaceholder = 'Search...',
    disabled = false,
    className = '',
    buttonClassName = '',
    searchInputClassName = '',
    dropdownClassName = '',
    inputOnly = false,
    inputOnlyDropdown = false,
    emptyMessage,
    inputValue = '',
    onInputChange,
    onInputKeyDown,
    autoFocus = false,
    inputAriaLabel,
    ariaLabelledBy,
    dropdownZIndex = 9999,
}) => {
    const selectId = useId().replace(/:/g, '-');
    const wrapperRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
    const [optionsMaxHeight, setOptionsMaxHeight] = useState(240);

    const selectedOption = useMemo(
        () => options.find((option) => option.value === value) ?? null,
        [options, value]
    );

    const filteredOptions = useMemo(() => {
        const trimmedQuery = (inputOnlyDropdown ? inputValue : query).trim().toLowerCase();
        if (!trimmedQuery) {
            return options;
        }

        return options.filter((option) => {
            const haystack = [option.label, option.value, ...(option.keywords ?? [])]
                .join(' ')
                .toLowerCase();
            return haystack.includes(trimmedQuery);
        });
    }, [inputOnlyDropdown, inputValue, options, query]);

    const updatePosition = useCallback(() => {
        const anchor = inputOnly ? inputRef.current : buttonRef.current;
        if (!anchor || !isOpen) return;

        const rect = anchor.getBoundingClientRect();
        const availableBelow = Math.max(window.innerHeight - rect.bottom - 12, 180);
        const dropdownMaxHeight = Math.min(320, availableBelow);
        setDropdownStyle({
            position: 'fixed',
            top: `${rect.bottom + 2}px`,
            left: `${rect.left}px`,
            width: `${Math.max(rect.width, 220)}px`,
            maxHeight: `${dropdownMaxHeight}px`,
            zIndex: dropdownZIndex,
        });
        setOptionsMaxHeight(Math.max(120, dropdownMaxHeight - (inputOnlyDropdown ? 12 : 57)));
    }, [dropdownZIndex, inputOnly, inputOnlyDropdown, isOpen]);

    useEffect(() => {
        if (!isOpen) return undefined;

        updatePosition();
        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [isOpen, updatePosition]);

    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            if (wrapperRef.current?.contains(target)) {
                return;
            }

            const dropdown = document.getElementById(`${selectId}-dropdown`);
            if (dropdown?.contains(target)) {
                return;
            }

            setIsOpen(false);
            setQuery('');
            onSearch?.('');
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsOpen(false);
                setQuery('');
                onSearch?.('');
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen, onSearch, selectId]);

    useEffect(() => {
        if (!isOpen || inputOnlyDropdown) return;

        const frame = window.requestAnimationFrame(() => {
            inputRef.current?.focus();
            inputRef.current?.select();
        });

        return () => window.cancelAnimationFrame(frame);
    }, [inputOnlyDropdown, isOpen]);

    const handleSelect = (nextValue: string) => {
        onChange(nextValue);
        setIsOpen(false);
        setQuery('');
        onSearch?.('');
    };

    return (
        <div ref={wrapperRef} className={`relative ${className}`}>
            {inputOnly ? (
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} aria-hidden="true" />
                    <input
                        ref={inputOnlyDropdown ? inputRef : undefined}
                        type="search"
                        value={inputValue}
                        onFocus={() => {
                            if (inputOnlyDropdown && !disabled) setIsOpen(true);
                        }}
                        onChange={(event) => {
                            onInputChange?.(event.target.value);
                            if (inputOnlyDropdown) setIsOpen(true);
                        }}
                        onKeyDown={onInputKeyDown}
                        aria-expanded={inputOnlyDropdown ? isOpen : undefined}
                        aria-controls={inputOnlyDropdown ? `${selectId}-dropdown` : undefined}
                        aria-autocomplete={inputOnlyDropdown ? 'list' : undefined}
                        placeholder={searchPlaceholder}
                        aria-label={inputAriaLabel || searchPlaceholder}
                        disabled={disabled}
                        autoFocus={autoFocus}
                        className={`w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 ${searchInputClassName}`}
                    />
                </div>
            ) : (
            <button
                ref={buttonRef}
                type="button"
                id={ariaLabelledBy ? `${selectId}-button` : undefined}
                aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${selectId}-button` : undefined}
                disabled={disabled}
                onClick={() => {
                    if (disabled) return;
                    if (isOpen) {
                        setIsOpen(false);
                        setQuery('');
                        onSearch?.('');
                    } else {
                        setIsOpen(true);
                    }
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-sm text-gray-900 shadow-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 ${buttonClassName}`}
            >
                <span className={selectedOption ? '' : 'text-gray-400 dark:text-gray-400'}>
                    {selectedOption?.label ?? placeholder}
                </span>
                <ChevronDown size={16} className={`shrink-0 transition ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            )}

            {isOpen && (!inputOnly || inputOnlyDropdown) &&
                ReactDOM.createPortal(
                    <div
                        id={`${selectId}-dropdown`}
                        style={dropdownStyle}
                        className={`overflow-hidden rounded-lg border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-800 ${dropdownClassName}`}
                    >
                        {!inputOnlyDropdown && <div className="border-b border-gray-200 p-2 dark:border-gray-700">
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                                <input
                                    ref={inputRef}
                                    type="text"
                                    value={query}
                                    onChange={(event) => {
                                        const nextQuery = event.target.value;
                                        setQuery(nextQuery);
                                        onSearch?.(nextQuery);
                                    }}
                                    placeholder={searchPlaceholder}
                                    className={`w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 ${searchInputClassName}`}
                                />
                            </div>
                        </div>}
                        <div className="overflow-y-auto py-1" style={{ maxHeight: `${optionsMaxHeight}px` }}>
                            {loading ? (
                                <div className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400" role="status">Searching...</div>
                            ) : filteredOptions.length === 0 ? (
                                <div className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400">
                                    {inputOnlyDropdown && !inputValue.trim() ? 'Type a reference number to search' : emptyMessage || 'No matches found'}
                                </div>
                            ) : (
                                filteredOptions.map((option) => {
                                    const isSelected = option.value === value;
                                    return (
                                        <button
                                            key={option.value}
                                            type="button"
                                            onClick={() => handleSelect(option.value)}
                                            className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition hover:bg-gray-50 dark:hover:bg-gray-700/60 ${
                                                isSelected ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-200' : 'text-gray-900 dark:text-gray-100'
                                            }`}
                                        >
                                            {option.image ? <img src={option.image} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : null}
                                            {option.description ? (
                                                <span className="min-w-0 flex-1">
                                                    <span className="block font-medium">{option.label}</span>
                                                    <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{option.description}</span>
                                                </span>
                                            ) : (
                                                <span>{option.label}</span>
                                            )}
                                            {isSelected ? <Check size={16} className="shrink-0" /> : null}
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default SearchableSelect;
