import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import type { Book } from '../types';
import BottomSheet from './BottomSheet';
import Cover from './Cover';
import Icon from './Icon';
import ScreenHeader, { HeaderButton } from './ScreenHeader';
import './Recommendations.css';
import { getBooks } from '../lib/db';
import {
  fetchTrending,
  fetchSubject,
  searchOpenLibrary,
  searchByGenre as olSearchByGenre,
  searchByAuthor as olSearchByAuthor,
  fetchWorkDetails,
  type OLBook,
  type OLSearchResult,
} from '../lib/openLibrary';
type DiscoveryTab = 'trending' | 'genres' | 'foryou';

type Recommendation = OLBook | OLSearchResult;

interface Preferences {
  topGenres: { genre: string; count: number }[];
  avgPages: number;
  lengthBucket: 'short' | 'medium' | 'long';
  topAuthors: { author: string; avgRating: number }[];
  totalRated: number;
}

type FilterMode = 'genre' | 'author' | 'all';

const GENRES = [
  'Fiction', 'Science Fiction', 'Fantasy', 'Mystery',
  'Romance', 'Thriller', 'History', 'Biography',
  'Science', 'Philosophy',
];

const TABS: { key: DiscoveryTab; label: string }[] = [
  { key: 'trending', label: 'Trending' }, { key: 'genres', label: 'Browse' }, { key: 'foryou', label: 'For you' },
];

const LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese'];

export default function Recommendations({ books, onAddBook, onQuickAdd, onOpenAccount }: { books: Book[]; onAddBook: (book: Partial<Book>) => void; onQuickAdd: (book: Partial<Book>) => Promise<void>; onOpenAccount: () => void }) {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [sections, setSections] = useState<{ title: string; books: Recommendation[]; loading: boolean }[]>([]);
  const [activeFilter, setActiveFilter] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Recommendation[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [langFilter, setLangFilter] = useState<string>('all');
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [offlineError, setOfflineError] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [searchError, setSearchError] = useState(false);

  // Discovery tab state
  const [activeTab, setActiveTab] = useState<DiscoveryTab>('trending');
  const [trendingBooks, setTrendingBooks] = useState<OLBook[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [trendingError, setTrendingError] = useState(false);
  const [selectedGenre, setSelectedGenre] = useState<string>('Fiction');
  const [genreBooks, setGenreBooks] = useState<OLBook[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);
  const [genreError, setGenreError] = useState(false);

  // Hearts used to save here; they add to Planned now.
  useEffect(() => { try { localStorage.removeItem('wishlist'); } catch { /* storage unavailable */ } }, []);

  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); setOfflineError(false); setFetchError(false); };
    const handleOffline = () => { setIsOnline(false); setOfflineError(true); };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);

  useEffect(() => {
    getBooks({ status: 'finished' }).then(books => {
      if (!books.length) return;
      const rated = books.filter(b => b.rating != null);
      const totalRated = rated.length;
      const genreCounts: Record<string, number> = {};
      for (const b of books) { if (b.genre) genreCounts[b.genre] = (genreCounts[b.genre] ?? 0) + 1; }
      const topGenres = Object.entries(genreCounts).map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count).slice(0, 5);
      const authorRatings: Record<string, { total: number; count: number }> = {};
      for (const b of rated) {
        if (!b.author) continue;
        if (!authorRatings[b.author]) authorRatings[b.author] = { total: 0, count: 0 };
        authorRatings[b.author].total += b.rating ?? 0;
        authorRatings[b.author].count += 1;
      }
      const topAuthors = Object.entries(authorRatings).map(([author, { total, count }]) => ({ author, avgRating: Math.round((total / count) * 10) / 10 })).filter(a => a.avgRating >= 4).sort((a, b) => b.avgRating - a.avgRating).slice(0, 3);
      const withPages = books.filter(b => b.pages != null && b.pages > 0);
      const avgPages = withPages.length ? Math.round(withPages.reduce((s, b) => s + (b.pages ?? 0), 0) / withPages.length) : 300;
      const lengthBucket: 'short' | 'medium' | 'long' = avgPages < 250 ? 'short' : avgPages > 400 ? 'long' : 'medium';
      setPreferences({ topGenres, avgPages, lengthBucket, topAuthors, totalRated });
    });
  }, []);

  const buildSections = useCallback((prefs: Preferences) => {
    const newSections: { title: string; books: Recommendation[]; loading: boolean }[] = [];
    if (prefs.topGenres.length) {
      const primaryGenre = prefs.topGenres[0].genre;
      newSections.push({ title: `Because you love ${primaryGenre}`, books: [], loading: true });
      newSections.push({ title: `Highly rated in your genres`, books: [], loading: true });
      if (prefs.topAuthors.length) newSections.push({ title: `More from authors you rated highly`, books: [], loading: true });
      if (prefs.avgPages) newSections.push({ title: `${prefs.lengthBucket.charAt(0).toUpperCase() + prefs.lengthBucket.slice(1)} reads (~${prefs.avgPages}p avg)`, books: [], loading: true });
    } else {
      // No preferences yet — show popular genres as fallback
      newSections.push({ title: 'Popular in Fiction', books: [], loading: true });
      newSections.push({ title: 'Popular in Fantasy', books: [], loading: true });
      newSections.push({ title: 'Popular in Science', books: [], loading: true });
    }
    setSections(newSections);
    const fetchSections = async () => {
      const genre = prefs.topGenres[0]?.genre;
      const author = prefs.topAuthors[0]?.author;
      const maxPages = prefs.lengthBucket === 'short' ? 250 : prefs.lengthBucket === 'long' ? undefined : 400;
      const hasPrefs = prefs.topGenres.length > 0;
      const fetches = hasPrefs ? [
        genre ? olSearchByGenre(genre, maxPages).catch(() => []) : Promise.resolve([]),
        genre ? olSearchByGenre(genre, undefined, undefined, 8).catch(() => []) : Promise.resolve([]),
        author ? olSearchByAuthor(author).catch(() => []) : Promise.resolve([]),
        genre && maxPages ? olSearchByGenre(genre, maxPages).catch(() => []) : Promise.resolve([]),
      ] : [
        // Fallback: fetch popular books from common genres
        olSearchByGenre('fiction').catch(() => []),
        olSearchByGenre('fantasy').catch(() => []),
        olSearchByGenre('science').catch(() => []),
        Promise.resolve([]),
      ];
      const results = await Promise.all(fetches);
      const anySectionHasResults = results.some(r => r.length > 0);
      if (!anySectionHasResults) setFetchError(true);
      setSections(prev => prev.map((s, i) => ({ ...s, books: results[i] || [], loading: false })));
    };
    fetchSections();
  }, []);

  useEffect(() => {
    if (preferences) {
      if (!isOnline) { setOfflineError(true); setSections([]); return; }
      setOfflineError(false);
      setFetchError(false);
      buildSections(preferences);
    }
  }, [preferences, buildSections, isOnline]);

  // Trending fetch
  useEffect(() => {
    if (activeTab !== 'trending') return;
    setTrendingLoading(true);
    setTrendingError(false);
    fetchTrending(20)
      .then(data => { setTrendingBooks(data); setTrendingLoading(false); })
      .catch(() => { setTrendingError(true); setTrendingLoading(false); });
  }, [activeTab]);

  // Genre fetch
  useEffect(() => {
    if (activeTab !== 'genres') return;
    setGenreLoading(true);
    setGenreError(false);
    fetchSubject(selectedGenre, 24)
      .then(data => { setGenreBooks(data.works); setGenreLoading(false); })
      .catch(() => { setGenreError(true); setGenreLoading(false); });
  }, [activeTab, selectedGenre]);

  // Debounce + last-write-wins. This input previously fired one Open Library
  // request per keystroke with no cancellation, so typing "brandon sanderson"
  // put 15 requests in flight at once; whichever landed last won, which was not
  // necessarily the one matching what had been typed.
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
  }, []);

  const handleSearch = useCallback((q: string) => {
    setSearchQuery(q);
    setSearchResults([]);
    setSearchError(false);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    // Invalidate any in-flight request: its results are already stale.
    const seq = ++searchSeqRef.current;

    if (q.length < 3) { setSearchResults([]); setSearchLoading(false); return; }
    if (!isOnline) return;

    setSearchLoading(true);
    searchDebounceRef.current = setTimeout(() => {
      // 'q' rather than 'title', to match what the placeholder promises. On
      // title= a search for "brandon sanderson" returned books with his name in
      // the title ("Brandon Sanderson's White Sand", "Sampler") instead of his
      // novels. Pure-title searches rank the same either way.
      searchOpenLibrary(q, 8, 'q')
        .then(data => { if (seq === searchSeqRef.current) setSearchResults(data || []); })
        .catch(() => { if (seq === searchSeqRef.current) setSearchError(true); })
        .finally(() => { if (seq === searchSeqRef.current) setSearchLoading(false); });
    }, 300);
  }, [isOnline]);

  function handleAddBook(book: Recommendation) {
    onAddBook({ title: book.title, author: book.author, pages: book.pages, genre: book.genre, cover_url: book.coverUrl, description: book.description, language: book.language, openlibrary_key: book.key, status: 'planned' });
  }
  const cardProps = { libraryBooks: books, onAdd: handleAddBook, onQuickAdd };

  const totalBooks = sections.reduce((s, sec) => s + sec.books.length, 0);
  const tabBooks = activeTab === 'trending' ? trendingBooks : activeTab === 'genres' ? genreBooks : activeFilter === 'all' ? sections.flatMap(sec => sec.books) : [];
  const visibleLanguages = (searchQuery && searchResults.some(book => book.language)) || tabBooks.some(book => book.language);
  const tabLanguage = tabBooks.some(book => book.language) ? langFilter : 'all';
  const filteredSections = sections.map(sec => ({ ...sec, books: tabLanguage === 'all' ? sec.books : sec.books.filter(b => b.language === tabLanguage) })).filter(sec => sec.books.length > 0 || sec.loading);

  useEffect(() => {
    let isTouching = false;
    const onTouchStart = () => { isTouching = true; };
    const onTouchEnd = () => { setTimeout(() => { isTouching = false; }, 100); };
    const handleScroll = () => {
      if (!isTouching) return;
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) { (active as HTMLElement).blur(); }
    };
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => { window.removeEventListener('touchstart', onTouchStart); window.removeEventListener('touchend', onTouchEnd); window.removeEventListener('scroll', handleScroll); };
  }, []);

  const inLanguage = (list: Recommendation[]) => tabLanguage === 'all' ? list : list.filter(book => book.language === tabLanguage);
  const filteredSearch = langFilter === 'all' || !searchResults.some(book => book.language) ? searchResults : searchResults.filter(book => book.language === langFilter);
  const retryTrending = () => {
    setTrendingError(false); setTrendingLoading(true);
    fetchTrending(20).then(d => { setTrendingBooks(d); setTrendingLoading(false); }).catch(() => { setTrendingError(true); setTrendingLoading(false); });
  };
  const retryGenre = () => {
    setGenreError(false); setGenreLoading(true);
    fetchSubject(selectedGenre, 24).then(d => { setGenreBooks(d.works); setGenreLoading(false); }).catch(() => { setGenreError(true); setGenreLoading(false); });
  };
  const searching = searchQuery.length >= 3 && !offlineError;
  const status = searching ? (searchLoading ? 'Searching...' : searchError ? null : `${searchResults.length} ${searchResults.length === 1 ? 'result' : 'results'} for "${searchQuery}"`)
    : offlineError ? 'Connect to the internet to discover books'
    : activeTab === 'foryou' && preferences && !fetchError ? `${totalBooks ? `${totalBooks} recommendations · based` : 'Based'} on your ${preferences.totalRated} rated books` : null;

  return (
    <div>
      <ScreenHeader title="Discover" actions={<HeaderButton icon="user" label="Account" onClick={onOpenAccount} />} />
      <div className="ds">
        <div className="ds-search">
          <Icon name="search" size={18} />
          <input className="input-field ds-search__input" type="search" aria-label="Search any book or author" value={searchQuery}
            onChange={e => handleSearch(e.target.value)} placeholder="Search any book or author..." autoComplete="off" enterKeyHint="search" />
          {searchLoading && <span className="ds-spinner ds-search__spinner" aria-hidden="true" />}
        </div>

        <div className="ds-tabs" role="group" aria-label="Discover">
          {TABS.map(tab => (
            <button key={tab.key} type="button" className="ds-tab" aria-pressed={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}><span>{tab.label}</span></button>
          ))}
        </div>

        {visibleLanguages && <div className="ds-chips" role="group" aria-label="Language">
          {['all', ...LANGUAGES].map(lang => <Chip key={lang} active={langFilter === lang} onClick={() => setLangFilter(lang)}>{lang === 'all' ? 'All languages' : lang}</Chip>)}
        </div>}

        {status && <p className="ds-status">{status}</p>}

        {offlineError && (
          <div className="ds-message" role="alert">
            <Icon name="offline" />
            <h2>No internet connection</h2>
            <p>Discover requires an internet connection to search Open Library.</p>
            <button type="button" className="btn-quiet"
              onClick={() => { if (!navigator.onLine) return; setOfflineError(false); setFetchError(false); if (preferences) buildSections(preferences); }}>
              Check connection
            </button>
          </div>
        )}
        {searching && searchError && <LoadError text="Could not search Open Library." onRetry={() => handleSearch(searchQuery)} />}

        {filteredSearch.length > 0 && <Section title={`Search: "${searchQuery}"`} books={filteredSearch} {...cardProps} />}

        {activeTab === 'trending' && (
          <div className="ds-panel">
            {trendingLoading && <><p className="ds-status" role="status">Loading popular books...</p><Skeletons count={6} /></>}
            {trendingError && !trendingLoading && <LoadError text="Could not load trending books." onRetry={retryTrending} />}
            {!trendingLoading && !trendingError && trendingBooks.length > 0 && <Grid books={inLanguage(trendingBooks)} {...cardProps} />}
          </div>
        )}

        {activeTab === 'genres' && (
          <div className="ds-panel">
            <div className="ds-chips" role="group" aria-label="Genre">
              {GENRES.map(genre => <Chip key={genre} active={selectedGenre === genre} onClick={() => setSelectedGenre(genre)}>{genre}</Chip>)}
            </div>
            {genreLoading && <Skeletons count={6} />}
            {genreError && !genreLoading && <LoadError text={`Could not load ${selectedGenre} books.`} onRetry={retryGenre} />}
            {!genreLoading && !genreError && genreBooks.length > 0 && <Grid books={inLanguage(genreBooks)} {...cardProps} />}
            {!genreLoading && !genreError && genreBooks.length === 0 && <p className="ds-message">No books found for {selectedGenre}.</p>}
          </div>
        )}

        {activeTab === 'foryou' && (
          <div className="ds-panel">
            {preferences && (
              <div className="ds-chips" role="group" aria-label="Recommendations by">
                {([['all', 'All for you'], ['genre', preferences.topGenres[0]?.genre || 'By genre'], ['author', preferences.topAuthors[0]?.author?.split(' ').pop() || 'By author']] as [FilterMode, string][]).map(([key, label]) => (
                  <Chip key={key} active={activeFilter === key} onClick={() => setActiveFilter(key)}>{label}</Chip>
                ))}
              </div>
            )}
            {!searchQuery && activeFilter === 'all' && fetchError && !offlineError && preferences
              && <LoadError text="Could not load recommendations." onRetry={() => { setFetchError(false); buildSections(preferences); }} />}
            {!searchQuery && activeFilter === 'all' && filteredSections.map(section => section.loading
              ? <div key={section.title}><SectionHeader title={section.title} /><Skeletons count={3} /></div>
              : <Section key={section.title} title={section.title} books={section.books} {...cardProps} />)}
            {activeFilter === 'genre' && preferences && <GenreSection genre={preferences.topGenres[0]?.genre} {...cardProps} />}
            {activeFilter === 'author' && preferences && preferences.topAuthors[0] && <AuthorSection author={preferences.topAuthors[0].author} {...cardProps} />}
            {!preferences && <p className="ds-message">Not enough data yet. Rate a few books to get personalized recommendations!</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="ds-chip" aria-pressed={active} onClick={onClick}>{children}</button>;
}

function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return <div className="ds-message" role="alert"><p>{text}</p><button type="button" className="btn-quiet" onClick={onRetry}>Retry</button></div>;
}

function Skeletons({ count }: { count: number }) {
  return <div className="ds-grid" aria-hidden="true">
    {Array.from({ length: count }, (_, i) => <div key={i} className="ds-skeleton"><div className="ds-skeleton__cover" /><div className="ds-skeleton__line" /><div className="ds-skeleton__line ds-skeleton__line--short" /></div>)}
  </div>;
}

// ── Discovery card ───────────────────────────────────────────

type CardProps = {
  libraryBooks: Book[];
  onAdd: (book: Recommendation) => void;
  onQuickAdd: (book: Partial<Book>) => Promise<void>;
};

function formatCount(n: number | undefined): string {
  if (!n) return '';
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function DiscoveryCard({ book, libraryBooks, onAdd, onQuickAdd }: CardProps & { book: Recommendation }) {
  const [showDetail, setShowDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const normalize = (value: string) => value.trim().toLowerCase();
  const inLibrary = added || libraryBooks.some(existing =>
    (book.key && existing.openlibrary_key === book.key) ||
    (normalize(existing.title) === normalize(book.title) && normalize(existing.author || '') === normalize(book.author || '')),
  );

  async function quickAdd() {
    if (pending.current || inLibrary) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    let details: { genre: string | null; description: string | null } = { genre: null, description: null };
    try { details = await fetchWorkDetails(book.key); } catch { /* add using search data */ }
    try {
      await onQuickAdd({ title: book.title, author: book.author, pages: book.pages, cover_url: book.coverUrl,
        genre: details.genre || book.genre, description: details.description || book.description,
        language: book.language, openlibrary_key: book.key, status: 'planned' });
      setAdded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add book');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const cover = { title: book.title, author: book.author, cover_url: book.coverUrl };
  const readers = 'readinglogCount' in book ? book.readinglogCount : undefined;

  return <div className="ds-cell">
    <button type="button" className="ds-open" aria-label={[book.title, book.author].filter(Boolean).join(', ')} onClick={() => setShowDetail(true)}>
      <Cover book={cover} />
      <span className="ds-title">{book.title}</span>
      <span className="ds-author">{book.author}</span>
      {(!!book.rating || !!readers) && <span className="ds-rating">
        {!!book.rating && <><span className="ds-star"><Icon name="star" size={12} /></span>{book.rating.toFixed(1)}</>}
        {!!readers && <span className="ds-readers"><ReadersIcon />{formatCount(readers)}<span className="sr-only"> readers</span></span>}
      </span>}
    </button>
    <div className="ds-corner">
      <button type="button" className="ds-add" onClick={() => void quickAdd()} disabled={saving || inLibrary}
        aria-label={inLibrary ? `${book.title} already in library` : `Add ${book.title} to library`} aria-pressed={inLibrary} aria-busy={saving}>
        <span>{saving ? <span className="ds-spinner" /> : <Icon name={inLibrary ? 'check' : 'plus'} size={20} />}</span>
      </button>
    </div>
    {error && <div role="alert" className="ds-error">{error}</div>}
    <BottomSheet open={showDetail} onClose={() => setShowDetail(false)} title={book.title}>
      <div className="ds-detail">
        <div className="ds-detail__head">
          <Cover book={cover} className="ds-detail__cover" />
          <div className="ds-detail__facts">
            <p className="ds-detail__author">{book.author}</p>
            {!!book.rating && <p className="ds-rating"><span className="ds-star"><Icon name="star" size={14} /></span>{book.rating.toFixed(1)} / 5</p>}
            <p>{[book.pages ? `${book.pages} pages` : null, book.year, book.genre].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {book.description && <p className="ds-detail__text">{book.description.slice(0, 400)}</p>}
        <button type="button" className="btn-primary" onClick={() => { onAdd(book); setShowDetail(false); }}>Add to Library</button>
        <button type="button" className="btn-quiet" onClick={() => setShowDetail(false)}>Close</button>
      </div>
    </BottomSheet>
  </div>;
}

function ReadersIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5M15.5 5.5a3.2 3.2 0 0 1 0 6M17.5 14.4c1.9.7 3.1 2.2 3.5 4.6"/></svg>;
}

function Grid({ books, ...cardProps }: { books: Recommendation[] } & CardProps) {
  return <div className="ds-grid">{books.map(book => <DiscoveryCard key={book.key} book={book} {...cardProps} />)}</div>;
}

function Section({ title, books, ...cardProps }: { title: string; books: Recommendation[] } & CardProps) {
  if (!books.length) return null;
  return <section><SectionHeader title={title} count={books.length} /><Grid books={books} {...cardProps} /></section>;
}

function GenreSection({ genre, ...cardProps }: { genre: string | undefined } & CardProps) {
  const [books, setBooks] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { if (!genre) return; setLoading(true); olSearchByGenre(genre, undefined, undefined, 8).then(data => { setBooks(data || []); setLoading(false); }).catch(() => setLoading(false)); }, [genre]);
  if (loading) return <Skeletons count={6} />;
  return <Section title={`${genre} — highly rated`} books={books} {...cardProps} />;
}

function AuthorSection({ author, ...cardProps }: { author: string } & CardProps) {
  const [books, setBooks] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { olSearchByAuthor(author).then(data => { setBooks(data || []); setLoading(false); }).catch(() => setLoading(false)); }, [author]);
  if (loading) return <Skeletons count={6} />;
  return <Section title={`More by ${author}`} books={books} {...cardProps} />;
}

function SectionHeader({ title, count }: { title: string; count?: number }) {
  return <div className="ds-section"><h2>{title}</h2>{count !== undefined && <span>{count} {count === 1 ? 'book' : 'books'}</span>}</div>;
}
