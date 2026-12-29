import { createPortal } from 'react-dom';
import React, { useState, useEffect, useLayoutEffect, useCallback, lazy, Suspense, useRef, type MutableRefObject, type ReactNode } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import type { Book } from './types';
import { getBooks, createBook, updateBook, deleteBook, getStats, exportBooks, importBooks } from './lib/db';
import type { Stats } from './lib/db';
import { isLoggedIn, getUsername, logout, setOnAuthExpired, changePassword } from './lib/auth';
import { fullSync, startAutoSync, stopAutoSync, onBookChange, subscribeSyncStatus } from './lib/sync';
import BookList from './components/BookList';
import Dashboard from './components/Dashboard';
import BottomNav from './components/BottomNav';
import AuthScreen from './components/AuthScreen';
import AccountSheet from './components/AccountSheet';
import CoverSearchSheet from './components/CoverSearchSheet';
import StatsScreen from './components/Stats';
import Toasts from './components/Toasts';
import PushScreen, { useDialogFocus } from './components/PushScreen';
import { pushOverlay } from './lib/overlayHistory';
import useToasts from './lib/useToasts';
import useMissingCovers from './lib/useMissingCovers';
import useBookActions from './lib/useBookActions';
import PullToRefresh from './components/PullToRefresh';
import AchievementConfetti from './components/AchievementConfetti';
import BottomSheet from './components/BottomSheet';
import BookPage from './components/BookPage';
import type { BookFormDraft } from './components/BookForm';
import ScreenHeader from './components/ScreenHeader';
import { SkeletonHome, SkeletonLibrary } from './components/SkeletonCard';
import { lookupISBN } from './api/bookLookup';
import { getReadingGoal, setReadingGoal } from './lib/settings';
import { awardIcon } from './lib/awardIcons';
import useReadingLog from './lib/useReadingLog';
import { pageHeight } from './lib/pageHeight';

// Lazy-load heavy components to reduce initial bundle size
const Recommendations = lazy(() => import('./components/Recommendations'));
const BarcodeScanner = lazy(() => import('./components/BarcodeScanner'));
const BookForm = lazy(() => import('./components/BookForm'));
const YearInReview = lazy(() => import('./components/YearInReview'));

// ── Loading fallbacks for lazy components ──────────────────────────────
function PageLoader() {
  return <div className="app-loader">Loading...</div>;
}

function ModalLoader() {
  return (
    <div className="modal-overlay">
      <div className="modal-box app-loader app-loader--modal">Loading...</div>
    </div>
  );
}

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPass !== confirm) { setError('Passwords don\'t match'); return; }
    if (newPass.length < 8) { setError('New password must be at least 8 characters'); return; }
    setLoading(true);
    try {
      await changePassword(current, newPass);
      setSuccess(true);
      closeTimer.current = setTimeout(onClose, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password');
    } finally { setLoading(false); }
  };

  if (success) return <p className="password-form password-form__done" role="status">Password updated</p>;

  return (
    <form className="password-form" onSubmit={handleSubmit}>
      <label>Current password
        <input className="input-field" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} required />
      </label>
      <label>New password
        <input className="input-field" type="password" autoComplete="new-password" value={newPass} onChange={e => setNewPass(e.target.value)} required minLength={8} />
      </label>
      <label>Confirm new password
        <input className="input-field" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} required />
      </label>
      {error && <p className="password-form__error" role="alert">{error}</p>}
      <button type="submit" className="btn-primary" disabled={loading}>{loading ? 'Updating...' : 'Update password'}</button>
    </form>
  );
}

/** The add/edit form's layer. Focus stays inside. Escape does nothing and Back asks first, so typed text isn't lost. */
function FormSheet({ label, typed, onClose, children }: { label: string; typed: MutableRefObject<boolean>; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  useDialogFocus(ref, () => {}, 220);
  useEffect(() => {
    let release = () => {};
    const register = () => {
      release = pushOverlay(() => {
        if (!typed.current || window.confirm('Discard what you typed?')) latestClose.current();
        else register();
      });
    };
    register();
    return () => release();
  }, [typed]);
  return <div ref={ref} tabIndex={-1} className="modal-overlay book-form-overlay" role="dialog" aria-modal="true" aria-label={label}
    onChange={() => { typed.current = true; }}>{children}</div>;
}

type Page = 'dashboard' | 'books' | 'recommendations' | 'stats';

const PAGE_ORDER: Page[] = ['dashboard', 'books', 'recommendations', 'stats'];

function getSlideDirection(from: Page, to: Page): 'left' | 'right' | 'none' {
  const fromIdx = PAGE_ORDER.indexOf(from);
  const toIdx = PAGE_ORDER.indexOf(to);
  if (toIdx > fromIdx) return 'left';  // forward: slide from right
  if (toIdx < fromIdx) return 'right'; // back: slide from left
  return 'none';
}

// ── Theme ──────────────────────────────────────────────────────────────
const THEME_KEY = 'booktracker_theme';

function getInitialTheme(): 'dark' | 'light' {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [page, setPage] = useState<Page>('dashboard');
  const [slideDir, setSlideDir] = useState<'left' | 'right' | 'none'>('none');
  const [books, setBooks] = useState<Book[]>([]);
  const log = useReadingLog(books, true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [readingGoal, setReadingGoalState] = useState(12);
  const [showForm, setShowForm] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | undefined>();
  const [initialFormData, setInitialFormData] = useState<BookFormDraft | undefined>(undefined);
  const [initialFormSource, setInitialFormSource] = useState<'scan' | 'recommendation' | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  // Kept here because the form closes for a scan and comes back with what was typed.
  const formTyped = useRef(false);
  const [showScanner, setShowScanner] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [detailBookId, setDetailBookId] = useState<number | null>(null);
  // Looked up on every render, so the open page is never stale.
  const detailBook = detailBookId == null ? null : books.find(b => b.id === detailBookId) ?? null;
  useEffect(() => { if (detailBookId != null && !detailBook) setDetailBookId(null); }, [detailBookId, detailBook]);
  const [libraryFilter, setLibraryFilter] = useState<{ key: number; series?: string; tag?: string; status?: Book['status'] } | null>(null);
  // A filter set from elsewhere only lasts for that visit to the Library.
  useEffect(() => { if (page !== 'books') setLibraryFilter(null); }, [page]);
  const [reviewYear, setReviewYear] = useState<number | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [prevUnlockedIds, setPrevUnlockedIds] = useState<string[]>([]);
  const [toastAchievement, setToastAchievement] = useState<{ id: string; name: string; icon: string } | null>(null);
  const [confettiTarget, setConfettiTarget] = useState<{ x: number; y: number } | null>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  // Until the first books arrive, an empty shelf means "not here yet", not "no books".
  const [firstLoad, setFirstLoad] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { items: toasts, show: showToast, dismiss: dismissToast, reportError } = useToasts();

  // Service Worker Registration + update detection
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      // No controller yet means this is the first install, not an update worth announcing.
      const isUpdate = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(reg => {
        // Browsers re-check the worker lazily, which can strand an installed PWA on an old
        // cached page for a long time. Ask on every launch.
        reg.update().catch(() => {});
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'activated' && isUpdate) {
                showToast({ id: 'update', message: 'Update ready', duration: 0,
                  action: { label: 'Update', onClick: () => window.location.reload() } });
              }
            });
          }
        });
      }).catch(() => {});
    }
  }, [showToast]);

  const fetchBooks = useCallback(async () => {
    try {
      setBooks(await getBooks());
    } catch (err) {
      reportError(err);
    }
  }, [reportError]);

  const fetchStats = useCallback(async () => {
    try {
      const data = await getStats();
      setStats(data);
    } catch (err: any) {
      console.error('Failed to fetch stats:', err.message);
    }
  }, []);

  const applyBook = useCallback((saved: Book) => setBooks(all => all.map(b => b.id === saved.id ? saved : b)), []);
  const covers = useMissingCovers({ applyBook, showToast, dismissToast });
  const { saveProgress, finishBook, startReading } = useBookActions({
    applyBook, refreshBooks: fetchBooks, refreshStats: fetchStats, show: showToast, dismiss: dismissToast, reportError,
  });

  // A finished sync may have brought in changes from another device: show them.
  useEffect(() => {
    let seen: number | null = null;
    return subscribeSyncStatus(status => {
      if (status.state !== 'idle' || status.lastSyncedAt === seen) return;
      seen = status.lastSyncedAt;
      void fetchBooks();
      void fetchStats();
    });
  }, [fetchBooks, fetchStats]);

  // Detect new achievement unlocks
  useEffect(() => {
    if (!stats) return;
    const currentIds = stats.achievements.filter(a => a.unlocked).map(a => a.id);
    const newIds = currentIds.filter(id => !prevUnlockedIds.includes(id));
    if (newIds.length > 0 && prevUnlockedIds.length > 0) {
      // Skip toast on initial load — only toast for real mid-session unlocks
      const newlyUnlocked = stats.achievements.find(a => a.id === newIds[0]);
      if (newlyUnlocked) {
        setToastAchievement({ id: newlyUnlocked.id, name: newlyUnlocked.name, icon: awardIcon(newlyUnlocked.id) });
        // Trigger confetti from the toast element
        setTimeout(() => {
          if (toastRef.current) {
            const rect = toastRef.current.getBoundingClientRect();
            setConfettiTarget({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
          }
          // Haptic
          try { if (navigator.vibrate) navigator.vibrate([20, 50, 20, 50, 20]); } catch {}
        }, 100);
        setTimeout(() => setToastAchievement(null), 4000);
      }
    }
    // Keep the same array when nothing changed: it is a dependency of this effect.
    setPrevUnlockedIds(prev =>
      prev.length === currentIds.length && prev.every((id, i) => id === currentIds[i]) ? prev : currentIds
    );
  }, [stats, prevUnlockedIds]);

  // Apply theme class on document
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('light');
    } else {
      root.classList.remove('light');
    }
    localStorage.setItem(THEME_KEY, theme);
    // The status bar takes this colour; match the page in either theme.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#0b0b0d');
  }, [theme]);

  // ── Auth state ────────────────────────────────────────────────────────
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  useEffect(() => {
    if (authChecked && isAuthenticated) void getReadingGoal().then(setReadingGoalState);
  }, [authChecked, isAuthenticated]);

  // Check auth on mount
  useEffect(() => {
    // Register 401 handler — auto-logout on token expiry
    setOnAuthExpired(() => {
      covers.reset();
      setShowAccount(false);
      setIsAuthenticated(false);
      setUsername(null);
      setAuthChecked(true);
    });

    const loggedIn = isLoggedIn();
    setIsAuthenticated(loggedIn);
    setUsername(getUsername());
    setAuthChecked(true);
    if (loggedIn) {
      void fullSync();
      startAutoSync(60_000);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthenticated = useCallback(async () => {
    setFirstLoad(true);
    setIsAuthenticated(true);
    setUsername(getUsername());
    await fullSync(); // Wait for initial sync before starting auto-poll
    startAutoSync(60_000);
    // Fetch books/stats after auth so the main app has data
    await Promise.all([fetchBooks(), fetchStats()]);
    setFirstLoad(false);
  }, [fetchBooks, fetchStats]);

  const handleOfflineMode = useCallback(() => {
    setIsAuthenticated(true); // Show main app
    setUsername(null); // No server user
    setAuthChecked(true);
    // Don't start sync — pure offline mode
  }, []);

  const handleLogout = useCallback(() => {
    covers.reset();
    stopAutoSync();
    logout();
    setIsAuthenticated(false);
    setUsername(null);
    setDetailBookId(null);
    // Their Undo belongs to the account that just left.
    dismissToast('progress');
    dismissToast('finish');
  }, [dismissToast, covers.reset]);

  useEffect(() => {
    Promise.all([fetchBooks(), fetchStats()]).finally(() => {
      setFirstLoad(false);
    });
  }, [fetchBooks, fetchStats]);

  // Install hint on iOS
  useEffect(() => {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
    if (isIOS && !isStandalone && !localStorage.getItem('booktracker_install_dismissed')) {
      showToast({ id: 'install', message: 'Add to your Home Screen from the Share menu', duration: 0 });
    }
  }, [showToast]);

  // ── iOS Safari Keyboard Fix ─────────────────────────────────────────────
  // iOS Safari doesn't always restore viewport height when the keyboard dismisses.
  // Use visualViewport API to detect keyboard open/close and force a re-layout.
  useEffect(() => {
    const root = document.documentElement;
    const handler = () => {
      // dynamic viewport height — accounts for on-screen keyboard
      const dvh = window.visualViewport
        ? window.visualViewport.height
        : window.innerHeight;
      const height = pageHeight({
        visible: dvh, width: window.innerWidth, screenWidth: window.screen.width, screenHeight: window.screen.height,
        // iOS's own flag: display-mode would also match apps installed on Android or a computer.
        installed: (navigator as Navigator & { standalone?: boolean }).standalone === true,
      });
      root.style.setProperty('--doc-height', `${height}px`);
      // Force layout recalc — fixes iOS Safari jumpy fixed elements
      root.style.setProperty('--kb-open', window.visualViewport && window.visualViewport.height < window.innerHeight * 0.75 ? '1' : '0');
    };
    handler();
    window.visualViewport?.addEventListener('resize', handler);
    window.visualViewport?.addEventListener('scroll', handler);
    window.addEventListener('resize', handler);
    return () => {
      window.visualViewport?.removeEventListener('resize', handler);
      window.visualViewport?.removeEventListener('scroll', handler);
      window.removeEventListener('resize', handler);
    };
  }, []);

  // Each tab starts at its top. The browser must not restore an older position when Back
  // closes a page over another tab.
  useLayoutEffect(() => {
    window.history.scrollRestoration = 'manual';
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [page]);

  // Page navigation with transition direction
  const navigateTo = useCallback((newPage: Page) => {
    setSlideDir(getSlideDirection(page, newPage));
    setPage(newPage);
  }, [page]);

  const openBook = (book: Book) => setDetailBookId(book.id ?? null);

  // Errors reach BookForm, which shows them inside the modal.
  const handleCreateBook = async (data: any) => {
    covers.fillIn(await createBook(data));
    await fetchBooks();
    await fetchStats();
    onBookChange();
    setShowForm(false);
    setInitialFormData(undefined);
  };

  const handleUpdateBook = async (data: any) => {
    if (!editingBook || editingBook.id == null) return;
    // The form may be older than a cover found while it was open: only a changed one is saved.
    const { cover_url, ...rest } = data;
    await updateBook(editingBook.id, (cover_url ?? null) === (editingBook.cover_url ?? null) ? rest : data);
    await fetchBooks();
    await fetchStats();
    onBookChange();
    setEditingBook(undefined);
    setShowForm(false);
  };

  const handleDeleteBook = async (id: number) => {
    if (!window.confirm('Delete this book? This cannot be undone.')) return;
    try {
      const { haptics } = await import('./lib/haptics');
      haptics.bookDeleted();
      await deleteBook(id);
      await fetchBooks();
      await fetchStats();
    } catch (err) {
      reportError(err);
    }
  };

  const handleAddBook = () => {
    formTyped.current = false;
    setEditingBook(undefined);
    setInitialFormData(undefined);
    setInitialFormSource(null);
    setFormNotice(null);
    setShowForm(true);
  };

  const handleRecommendationAdd = (data: Partial<Book>) => {
    formTyped.current = false;
    setEditingBook(undefined);
    setInitialFormData({ ...data, author: data.author ?? '' });
    setInitialFormSource('recommendation');
    setFormNotice(null);
    setShowForm(true);
  };

  const handleRecommendationQuickAdd = async (data: Partial<Book>) => {
    if (!data.title) throw new Error('Book title is required');
    covers.fillIn(await createBook({ ...data, title: data.title, status: 'planned' }));
    await Promise.all([fetchBooks(), fetchStats()]);
    onBookChange();
  };

  const handleEditBook = (book: Book) => {
    formTyped.current = false;
    setEditingBook(book);
    setInitialFormData(undefined);
    setInitialFormSource(null);
    setFormNotice(null);
    setShowForm(true);
  };

  const closeForm = () => { setShowForm(false); setEditingBook(undefined); setInitialFormData(undefined); };

  const handleScanDetected = async (isbn: string) => {
    setShowScanner(false);
    setScanLoading(true);
    dismissToast('error');
    try {
      const result = await lookupISBN(isbn);
      if (result) {
        const found: BookFormDraft = {
          title: result.title,
          author: result.author,
          pages: result.pages,
          genre: result.genre,
          cover_url: result.coverUrl,
          description: result.description,
          language: result.language,
          isbn: result.isbn,
          openlibrary_key: result.key,
          series: result.series ?? null,
          series_index: result.seriesIndex ?? null,
        };
        // What was typed before scanning stays, unless the scan knows better. What a lookup filled in was another book's.
        setInitialFormData(draft => {
          const kept = Object.entries(draft ?? {}).filter(([key]) => !(key in found) || draft?.typed?.includes(key));
          const merged: BookFormDraft = { ...Object.fromEntries(kept), ...Object.fromEntries(Object.entries(found).filter(([, value]) => value)) };
          merged.genreEdited = !!(draft?.genreEdited && draft.genre);
          merged.typed = draft?.typed?.filter(key => key === 'genre' ? merged.genreEdited : !found[key as keyof typeof found]);
          if (draft?.seriesEdited) { merged.series = draft.series; merged.series_index = draft.series_index; }
          if (merged.genreEdited) merged.genre = draft?.genre;
          return merged;
        });
        setInitialFormSource('scan');
        setFormNotice(null);
        setShowForm(true);
      } else {
        setInitialFormSource(null);
        setFormNotice(`ISBN ${isbn} wasn't found. Enter the details below.`);
        setShowForm(true);
      }
    } catch {
      setInitialFormSource(null);
      setFormNotice("Book lookup failed. Enter the details below.");
      setShowForm(true);
    } finally {
      setScanLoading(false);
    }
  };

  const handleExport = () => {
    exportBooks();
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    showToast({ id: 'import', message: 'Importing…', duration: 0 });
    try {
      const { imported, skipped, failed } = await importBooks(file);
      showToast({ id: 'import', duration: failed ? 0 : 5000,
        message: `Imported ${imported} ${imported === 1 ? 'book' : 'books'}${skipped ? `, skipped ${skipped}` : ''}${failed ? `, failed ${failed}` : ''}` });
      await fetchBooks();
      await fetchStats();
    } catch (err) {
      dismissToast('import');
      reportError(err);
    } finally {
      // Reset input so same file can be re-selected
      input.value = '';
    }
  };

  if (!authChecked) return null;

  // ── Auth gate ─────────────────────────────────────────────────────────
  if (!isAuthenticated) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        onOfflineMode={handleOfflineMode}
      />
    );
  }

  const waitingForBooks = firstLoad && !books.length;

  return (
    <div className="app-shell">
      <input ref={fileInputRef} type="file" accept=".json" hidden onChange={handleImportFile} />
      <Toasts items={toasts} onDismiss={dismissToast} />
      <AccountSheet open={showAccount} onClose={() => setShowAccount(false)} username={username}
        theme={theme} onTheme={setTheme} onExport={handleExport} onImport={handleImportClick}
        onChangePassword={() => { setShowAccount(false); setShowChangePassword(true); }}
        onFindCovers={() => { setShowAccount(false); void covers.start(books); }}
        coverProgress={covers.state.phase === 'checking' || covers.state.phase === 'searching'
          ? `${covers.state.done} of ${covers.state.total}` : null}
        onLogout={() => { setShowAccount(false); handleLogout(); }} />
      <CoverSearchSheet open={covers.open} state={covers.state} onClose={covers.close} onStop={covers.stop}
        onRetry={() => void covers.start(books)} onBook={book => { covers.close(); openBook(book); }} />
      <main className="page-container">
        <div key={page} className={`page-slide-${slideDir}`}>
          {page === 'dashboard' && (waitingForBooks ? (
            <SkeletonHome />
          ) : (
            <PullToRefresh onRefresh={async () => { await Promise.all([fetchBooks(), fetchStats()]); }}>
              <Dashboard books={books} log={log ?? []} readingGoal={readingGoal}
                onSaveGoal={async goal => { setReadingGoalState(await setReadingGoal(goal)); }}
                onAddBook={handleAddBook} onBookClick={openBook} onSaveProgress={saveProgress} onFinishBook={finishBook}
                onOpenLibrary={status => { setLibraryFilter({ key: Date.now(), status }); navigateTo('books'); }}
                onOpenStats={() => navigateTo('stats')} onOpenAccount={() => setShowAccount(true)} />
            </PullToRefresh>
          ))}
          {page === 'books' && (waitingForBooks ? (
            <SkeletonLibrary />
          ) : (
            <PullToRefresh onRefresh={fetchBooks}>
              <BookList books={books} onDelete={handleDeleteBook} onOpenDetail={openBook}
                onRefresh={fetchBooks} onAddBook={handleAddBook} initialFilter={libraryFilter} />
            </PullToRefresh>
          ))}
          {page === 'recommendations' && <ErrorBoundary><Suspense fallback={<PageLoader />}>
            <Recommendations books={books} onAddBook={handleRecommendationAdd} onQuickAdd={handleRecommendationQuickAdd}
              onOpenAccount={() => setShowAccount(true)} />
          </Suspense></ErrorBoundary>}
          {page === 'stats' && (waitingForBooks ? (
            <div aria-busy="true"><ScreenHeader title="Stats" /><PageLoader /></div>
          ) : <ErrorBoundary><StatsScreen stats={stats} books={books} log={log} readingGoal={readingGoal}
            onBookClick={openBook} onOpenYearReview={setReviewYear} onOpenAccount={() => setShowAccount(true)} onAddBook={handleAddBook} /></ErrorBoundary>)}
        </div>
      </main>

      {/* ── CHANGE PASSWORD MODAL ── */}
      <BottomSheet open={showChangePassword} onClose={() => setShowChangePassword(false)} title="Change password">
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      </BottomSheet>

      {/* ── BOTTOM NAV ── */}
      {reviewYear !== null && (
        <ErrorBoundary><Suspense fallback={<PageLoader />}><YearInReview books={books} initialYear={reviewYear} onClose={() => setReviewYear(null)} /></Suspense></ErrorBoundary>
      )}
      <BottomNav currentPage={page} onNavigate={navigateTo} onAdd={handleAddBook} />

      {/* ── BOOK FORM MODAL ── */}
      {showForm && createPortal(
        <ErrorBoundary>
        <Suspense fallback={<ModalLoader />}>
          <FormSheet label={editingBook ? 'Edit book' : 'Add book'} typed={formTyped} onClose={closeForm}>
            <div className="modal-box book-form-box">
              <div className="modal-header book-form-header">
                <button type="button" className="book-form-cancel" onClick={closeForm}>Cancel</button>
                <span className="modal-title">{editingBook ? 'Edit book' : 'Add book'}</span>
              </div>
              <div className="book-form-body">
                {initialFormSource === 'scan' && !formNotice && !editingBook && (
                  <p className="auto-fill-hint">Filled in from the barcode</p>
                )}
                <BookForm
                  book={editingBook}
                  initialData={!editingBook ? initialFormData : undefined}
                  notice={formNotice}
                  tagSuggestions={[...new Set(books.flatMap(b => b.tags ?? []))].sort()}
                  onScan={editingBook ? undefined : draft => { setInitialFormData(draft); setInitialFormSource(null); setFormNotice(null); setShowForm(false); setShowScanner(true); }}
                  onSave={editingBook ? handleUpdateBook : handleCreateBook}
                  onCancel={closeForm}
                />
              </div>
            </div>
          </FormSheet>
        </Suspense>
        </ErrorBoundary>, document.body
      )}

      {/* One page per book: a tap on another while this one slides away must not close the new one. */}
      <PushScreen key={detailBookId} open={!!detailBook} onClose={() => setDetailBookId(null)} label={detailBook?.title ?? 'Book'}>
        {detailBook && <BookPage book={detailBook} log={log ?? []} openLibraryKey={detailBook.openlibrary_key ?? undefined}
          onSaveProgress={page => saveProgress(detailBook, page)} onMarkFinished={() => finishBook(detailBook)}
          onStartReading={() => startReading(detailBook)}
          onReread={async () => { await Promise.all([fetchBooks(), fetchStats()]); }}
          onOpenSeries={series => { setLibraryFilter({ key: Date.now(), series }); setDetailBookId(null); navigateTo('books'); }}
          onOpenTag={tag => { setLibraryFilter({ key: Date.now(), tag }); setDetailBookId(null); navigateTo('books'); }}
          onEdit={() => handleEditBook(detailBook)}
          onDelete={() => { if (detailBook.id != null) void handleDeleteBook(detailBook.id); }}
          onAddBook={handleRecommendationAdd} />}
      </PushScreen>

      {/* ── BARCODE SCANNER ── */}
      {showScanner && createPortal(
        <ErrorBoundary>
        <Suspense fallback={<ModalLoader />}>
          <BarcodeScanner onDetected={handleScanDetected} onClose={() => { setShowScanner(false); setShowForm(true); }} />
        </Suspense>
        </ErrorBoundary>, document.body
      )}

      {/* ── SCAN LOADING ── */}
      {scanLoading && createPortal(
        <div className="scan-overlay" role="status">
          <div className="scan-overlay-inner">
            <div className="scan-overlay-text">Looking up ISBN...</div>
            <div className="scan-overlay-track" aria-hidden="true"><div className="scan-overlay-bar" /></div>
          </div>
        </div>, document.body
      )}

      {/* ── ACHIEVEMENT TOAST ── */}
      {toastAchievement && createPortal(
        <div
          ref={toastRef}
          className="achievement-toast"
          onClick={() => setToastAchievement(null)}
        >
          <div className="achievement-toast-icon">{toastAchievement.icon}</div>
          <div className="achievement-toast-body">
            <div className="achievement-toast-label">Achievement unlocked!</div>
            <div className="achievement-toast-name">{toastAchievement.name}</div>
          </div>
          <button type="button" className="achievement-toast-close" aria-label="Close" onClick={(e) => { e.stopPropagation(); setToastAchievement(null); }}>×</button>
        </div>, document.body
      )}

      {/* ── CONFETTI ── */}
      {confettiTarget && createPortal(
        <AchievementConfetti
          x={confettiTarget.x}
          y={confettiTarget.y}
          onComplete={() => setConfettiTarget(null)}
        />, document.body
      )}
    </div>
  );
}
