import { useState, useRef, useEffect } from 'react';
import { searchBooks, type BookResult } from '../api/bookLookup';
import Cover from './Cover';
import Icon from './Icon';
import './TitleSearch.css';

export { type BookResult };

export function useBookSearch() {
  const [suggestions, setSuggestions] = useState<BookResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(false);
  const [searched, setSearched] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequenceRef = useRef(0);

  const search = (query: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const sequence = ++sequenceRef.current;
    setSuggestions([]);
    setError(false);
    setSearched(false);
    if (query.trim().length < 3) { setSearching(false); return; }
    setSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const results = await searchBooks(query);
        if (sequence === sequenceRef.current) { setSuggestions(results); setSearched(true); }
      } catch {
        if (sequence === sequenceRef.current) { setError(true); setSearched(true); }
      } finally {
        if (sequence === sequenceRef.current) setSearching(false);
      }
    }, 300);
  };

  useEffect(() => () => { sequenceRef.current++; if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  return { suggestions, searching, error, searched, search };
}

interface TitleSearchProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (book: BookResult) => void;
  suggestions: BookResult[];
  searching: boolean;
  error: boolean;
  searched: boolean;
  onSearch: (q: string) => void;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}

export function TitleSearch({ value, onChange, onSelect, suggestions, searching, error, searched, onSearch, id, invalid, describedBy }: TitleSearchProps) {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

  return (
    <div className="ts">
      <input
        id={id}
        className={`input-field${isOnline ? '' : ' ts-offline-input'}`}
        value={value}
        onChange={e => { onChange(e.target.value); onSearch(e.target.value); }}
        placeholder={isOnline ? "Start typing a book title..." : "No internet — enter book details manually"}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        readOnly={!isOnline}
      />

      {!isOnline && <span className="ts-offline"><Icon name="offline" size={16} />offline</span>}

      {!searching && (suggestions.length > 0 || searched) && (
        <div className="ts-menu">
          {suggestions.length === 0 && <p className="ts-note">{error ? "Couldn't search right now. You can enter the details yourself." : 'No matches. You can enter the details yourself.'}</p>}
          {suggestions.map((book, idx) => (
            <button key={idx} type="button" className="ts-option" onMouseDown={() => onSelect(book)}>
              <Cover book={{ title: book.title, author: book.author, cover_url: book.coverUrl }} className="ts-cover" size="S" label={false} />
              <span className="ts-text">
                <span className="ts-title">{book.title}</span>
                <span className="ts-sub">{book.author}</span>
                {book.pages && <span className="ts-sub">{book.pages} pages{book.genre ? ` · ${book.genre}` : ''}</span>}
              </span>
              <Icon name="chevron" size={18} />
            </button>
          ))}
          {suggestions.length > 0 && suggestions[0].source === 'apple' && <p className="ts-note">Results from Apple Books</p>}
        </div>
      )}

      {searching && (
        <div className="ts-menu ts-searching">
          <span className="ts-spinner" aria-hidden="true" />
          Searching…
        </div>
      )}
    </div>
  );
}
