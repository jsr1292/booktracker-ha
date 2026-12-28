import { useState, useEffect, useId, useRef } from 'react';
import type { Book } from '../types';
import { TitleSearch, useBookSearch } from './TitleSearch';
import { fetchWorkDetails } from '../lib/openLibrary';
import { completeBook } from '../lib/bookSources';
import type { BookResult } from '../api/bookLookup';
import { lookupISBN } from '../api/bookLookup';
import { cleanFormat, cleanSeriesIndex, cleanTags } from '../lib/bookFields';
import { localDateISO } from '../lib/utils';
import Icon from './Icon';
import './BookForm.css';

const LANGUAGES = [
  'English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese',
  'Dutch', 'Swedish', 'Norwegian', 'Danish', 'Finnish', 'Polish',
  'Russian', 'Japanese', 'Chinese', 'Korean', 'Arabic', 'Hindi',
  'Catalan', 'Basque', 'Galician', 'Other',
];

interface BookFormData {
  title: string;
  author: string;
  date_finished: string | null;
  pages: number | null;
  current_page: number | null;
  isbn: string | null;
  openlibrary_key: string | null;
  rating: number | null;
  genre: string | null;
  language: string | null;
  status: 'reading' | 'finished' | 'abandoned' | 'planned';
  date_started: string | null;
  cover_url: string | null;
  description: string | null;
  notes: string | null;
  format: 'paper' | 'ebook' | 'audio' | null;
  series: string | null;
  series_index: number | null;
  tags: string[];
}

/** What was typed, handed out for a barcode scan and taken back as `initialData`. */
export type BookFormDraft = Partial<BookFormData> & { seriesEdited?: boolean; genreEdited?: boolean; typed?: string[] };

type Format = 'paper' | 'ebook' | 'audio';
const FORMATS: { key: Format; label: string }[] = [
  { key: 'paper', label: 'Paper' },
  { key: 'ebook', label: 'Ebook' },
  { key: 'audio', label: 'Audio' },
];
const MAX_TAGS = 20;

interface Props {
  book?: Book;
  initialData?: BookFormDraft;
  onSave: (data: BookFormData) => Promise<void>;
  onCancel: () => void;
  /** Offers a barcode scan beside the title search. */
  onScan?: (draft: BookFormDraft) => void;
  notice?: string | null;
  /** Tags already used in the library, offered as suggestions. */
  tagSuggestions?: string[];
}

export default function BookForm({ book, initialData, onSave, notice, tagSuggestions = [], onScan }: Props) {
  const [title, setTitle] = useState(book?.title ?? initialData?.title ?? '');
  const [author, setAuthor] = useState(book?.author ?? initialData?.author ?? '');
  const [status, setStatus] = useState<'reading' | 'finished' | 'abandoned' | 'planned'>(
    book?.status ?? initialData?.status ?? 'reading'
  );
  const today = localDateISO();
  const [dateFinished, setDateFinished] = useState(
    book?.date_finished ?? initialData?.date_finished ?? today
  );
  const [dateStarted, setDateStarted] = useState(
    book?.date_started ?? initialData?.date_started ?? ''
  );
  const [pages, setPages] = useState(
    book?.pages?.toString() ?? initialData?.pages?.toString() ?? ''
  );
  const [currentPage, setCurrentPage] = useState(book?.current_page?.toString() ?? initialData?.current_page?.toString() ?? '');
  const [isbn, setIsbn] = useState(book?.isbn ?? initialData?.isbn ?? '');
  const [workKey, setWorkKey] = useState(book?.openlibrary_key ?? initialData?.openlibrary_key ?? null);
  const [isbnError, setIsbnError] = useState<string | null>(null);
  const [isbnLoading, setIsbnLoading] = useState(false);
  const [rating, setRating] = useState<number | ''>(book?.rating ?? initialData?.rating ?? '');
  const [genre, setGenre] = useState(book?.genre ?? initialData?.genre ?? '');
  const [language, setLanguage] = useState(book?.language ?? initialData?.language ?? '');
  const [description, setDescription] = useState(book?.description ?? initialData?.description ?? '');
  const [notes, setNotes] = useState(book?.notes ?? initialData?.notes ?? '');
  const [coverUrl, setCoverUrl] = useState(book?.cover_url ?? initialData?.cover_url ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [format, setFormat] = useState<Format | null>(cleanFormat(book?.format ?? initialData?.format));
  const [series, setSeries] = useState(book?.series ?? initialData?.series ?? '');
  const [seriesIndex, setSeriesIndex] = useState(
    (book?.series_index ?? initialData?.series_index)?.toString() ?? ''
  );
  const [tags, setTags] = useState<string[]>(cleanTags(book?.tags ?? initialData?.tags));
  const [tagDraft, setTagDraft] = useState('');
  // Lookups only pre-fill series when the user hasn't typed one.
  const seriesEdited = useRef(!!initialData?.seriesEdited);
  const seriesAutoFilled = useRef(!!initialData?.series || initialData?.series_index != null);
  const [showMore, setShowMore] = useState(!!(book?.notes || book?.description || book?.language || book?.series || book?.tags?.length));

  // When switching to 'reading', auto-fill dateStarted if empty. A restored draft whose
  // date was cleared stays cleared until the status changes.
  const keptStatus = useRef(initialData?.date_started === '' ? status : null);
  useEffect(() => {
    if (status === keptStatus.current) return;
    keptStatus.current = null;
    if (status === 'reading' && !dateStarted) {
      setDateStarted(today);
    }
  }, [status]);

  const [autoFilled, setAutoFilled] = useState(false);

  const { suggestions, searching, error, searched, search } = useBookSearch();

  const selectionSeq = useRef(0);
  /** Fields typed in since the last pick: its late details, or a scan that lacks them, must leave them alone. */
  const typed = useRef(new Set(initialData?.typed));
  const markEdited = (field: string) => { typed.current.add(field); };
  const genreEdited = useRef(!!initialData?.genreEdited);

  const fillSeries = (name?: string | null, index?: number | null) => {
    if (book || seriesEdited.current) return;
    if (!seriesAutoFilled.current && (series.trim() || seriesIndex.trim())) return;
    seriesAutoFilled.current = true;
    setSeries(name ?? '');
    setSeriesIndex(name && index != null ? String(index) : '');
  };

  useEffect(() => {
    const key = book?.openlibrary_key ?? initialData?.openlibrary_key;
    if (!key || (book?.genre ?? initialData?.genre) && (book?.description ?? initialData?.description) && (book?.series ?? initialData?.series)) return;
    let active = true;
    const seq = selectionSeq.current;
    fetchWorkDetails(key).then(details => {
      if (!active || seq !== selectionSeq.current) return;
      if (!(book?.genre ?? initialData?.genre) && !genreEdited.current && details.genre != null) setGenre(details.genre);
      if (!(book?.description ?? initialData?.description) && details.description != null) setDescription(details.description);
      if (!initialData?.series && details.series != null) fillSeries(details.series, details.seriesIndex);
    }).catch(() => {});
    return () => { active = false; };
  }, [book?.openlibrary_key, initialData?.openlibrary_key]);

  const handleSelect = (result: BookResult) => {
    const seq = ++selectionSeq.current;
    typed.current = new Set();
    genreEdited.current = false;
    // The pick replaces the last book whole, gaps included, so nothing of one book ends up on another.
    setTitle(result.title);
    setAuthor(result.author);
    setPages(result.pages?.toString() ?? '');
    setGenre(result.genre ?? '');
    setLanguage(result.language ?? '');
    setDescription(result.description ?? '');
    setCoverUrl(result.coverUrl ?? '');
    setWorkKey(result.key);
    setIsbn(result.isbn ?? '');
    setAutoFilled(true);
    setErrors(p => ({ ...p, title: '' }));
    fillSeries(result.series, result.seriesIndex);
    // The rest arrives later: it only fills in, and never over something typed since.
    void completeBook(result).then(details => {
      if (seq !== selectionSeq.current) return;
      const fill = (field: string, value: string | number | null, set: (value: string) => void) => {
        if (value != null && value !== '' && !typed.current.has(field)) set(String(value));
      };
      fill('author', details.author, setAuthor);
      fill('pages', details.pages, setPages);
      fill('genre', details.genre, setGenre);
      fill('language', details.language, setLanguage);
      fill('isbn', details.isbn, setIsbn);
      fill('description', details.description, setDescription);
      fill('cover', details.coverUrl, setCoverUrl);
      if (details.key) setWorkKey(details.key);
      if (details.series) fillSeries(details.series, details.seriesIndex);
    }).catch(() => {});
  };

  const [showSuggestions, setShowSuggestions] = useState(false);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = 'Required';
    if (!author.trim()) e.author = 'Required';
    if (status === 'finished' && !dateFinished) e.date = 'Required';
    if (pages && (isNaN(Number(pages)) || Number(pages) <= 0)) e.pages = 'Invalid';
    if (currentPage && (!Number.isSafeInteger(Number(currentPage)) || Number(currentPage) <= 0)) e.currentPage = 'Invalid';
    if (rating !== '' && (Number(rating) < 1 || Number(rating) > 5)) e.rating = '1-5';
    if (status === 'finished' && dateStarted && dateFinished && new Date(dateStarted + 'T00:00:00') > new Date(dateFinished + 'T00:00:00')) {
      e.dateStarted = 'Must be before finish date';
    }
    return e;
  };

  const scan = () => { selectionSeq.current++; onScan?.({
    title, author, status,
    date_finished: dateFinished,
    date_started: dateStarted,
    pages: pages ? Number(pages) : null,
    current_page: currentPage ? Number(currentPage) : null,
    isbn, openlibrary_key: workKey,
    rating: rating === '' ? null : rating,
    genre, language, description, notes, cover_url: coverUrl, format, series,
    series_index: seriesIndex.trim() && !Number.isNaN(Number(seriesIndex)) ? Number(seriesIndex) : null,
    tags: cleanTags([...tags, tagDraft]).slice(0, MAX_TAGS),
    seriesEdited: seriesEdited.current,
    genreEdited: genreEdited.current,
    typed: [...typed.current],
  }); };

  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [failedSubmits, setFailedSubmits] = useState(0);
  useEffect(() => {
    if (failedSubmits) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [failedSubmits]);
  /** Ties a field to its error message. */
  const invalid = (key: string) => errors[key]
    ? { 'aria-invalid': true, 'aria-describedby': `${id}-${key}` }
    : {};
  const errorText = (key: string) => errors[key]
    ? <p id={`${id}-${key}`} className="bf-error">{errors[key]}</p>
    : null;
  // Once the keyboard has opened, keep the field clear of the pinned bar.
  const keepVisible = (e: React.FocusEvent) => {
    const field = e.target;
    if (field.matches('input, textarea, select')) setTimeout(() => field.scrollIntoView?.({ block: 'nearest' }), 300);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    const errs = validate();
    if (Object.keys(errs).length) { setErrors(errs); setFailedSubmits(n => n + 1); return; }
    selectionSeq.current++;
    savingRef.current = true;
    setSaveError(null);
    setSaving(true);
    try {
      const bookData: BookFormData = {
        title: title.trim(),
        author: author.trim(),
        date_finished: status === 'finished' ? dateFinished : null,
        pages: pages ? Number(pages) : null,
        current_page: status === 'reading' && currentPage ? Math.min(Number(currentPage), pages ? Number(pages) : Number(currentPage)) : null,
        isbn: isbn.trim() || null,
        openlibrary_key: workKey,
        rating: rating !== '' ? Number(rating) : null,
        genre: genre.trim() || null,
        language: language.trim() || null,
        cover_url: coverUrl.trim() || null,
        description: description.trim() || null,
        notes: notes.trim() || null,
        format,
        series: series.trim() || null,
        series_index: series.trim() ? cleanSeriesIndex(seriesIndex.trim() === '' ? null : Number(seriesIndex)) : null,
        tags: cleanTags([...tags, tagDraft]).slice(0, MAX_TAGS),
        status,
        date_started: status === 'reading' ? (dateStarted || today) : (status === 'finished' ? dateStarted || null : null),
      };
      await onSave(bookData);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save book');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const addTags = (raw: string[]) => {
    setTags(prev => cleanTags([...prev, ...raw]).slice(0, MAX_TAGS));
  };
  const commitDraft = () => { if (tagDraft.trim()) addTags([tagDraft]); setTagDraft(''); };
  const draftTerm = tagDraft.trim().toLowerCase();
  const shownSuggestions = [...new Set(tagSuggestions)]
    .filter(t => !tags.includes(t) && (!draftTerm || t.includes(draftTerm)))
    .slice(0, 8);

  return (
    <form ref={formRef} onSubmit={handleSubmit} onFocus={keepVisible} className="bf">

      {notice && <p className="bf-notice">{notice}</p>}

      {autoFilled && <p className="bf-filled"><Icon name="check" size={16} />Auto-filled from search</p>}

      {/* Title with search */}
      <div>
        <label className="bf-label" htmlFor={`${id}-title-input`}>Title *</label>
        <div className="bf-title-row">
          <div className="bf-title-field" onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}>
            <TitleSearch
              id={`${id}-title-input`}
              invalid={!!errors.title}
              describedBy={errors.title ? `${id}-title` : undefined}
              value={title}
              onChange={val => { selectionSeq.current++; setWorkKey(null); setTitle(val); setAutoFilled(false); setErrors(p => ({ ...p, title: '' })); }}
              onSelect={handleSelect}
              suggestions={showSuggestions ? suggestions : []}
              searching={searching && showSuggestions}
              error={error}
              searched={searched && showSuggestions}
              onSearch={q => { search(q); setShowSuggestions(true); }}
            />
          </div>
          {onScan && <button type="button" className="scan-button" aria-label="Scan barcode" title="Scan barcode" onClick={scan}><Icon name="scan" /></button>}
        </div>
        {errorText('title')}
      </div>

      {/* Author */}
      <div>
        <label className="bf-label" htmlFor={`${id}-author-input`}>Author *</label>
        <input
          id={`${id}-author-input`}
          className="input-field"
          value={author}
          onChange={e => { markEdited('author'); setAuthor(e.target.value); }}
          placeholder="Author name"
          {...invalid('author')}
        />
        {errorText('author')}
      </div>

      {/* Status on its own row, so Pages and Rating have room for their values */}
      <div>
        <label className="bf-label" htmlFor={`${id}-status`}>Status</label>
        <select
          id={`${id}-status`}
          className="input-field"
          value={status}
          onChange={e => setStatus(e.target.value as 'reading' | 'finished' | 'abandoned' | 'planned')}
        >
          <option value="reading">Reading</option>
          <option value="planned">Planned</option>
          <option value="finished">Finished</option>
          <option value="abandoned">Abandoned</option>
        </select>
      </div>
      <div>
        <span id={`${id}-format`} className="bf-label">Format</span>
        <div className="segmented bf-format" role="group" aria-labelledby={`${id}-format`}>
          {FORMATS.map(f => (
            <button
              key={f.key}
              type="button"
              className={`segmented-item${format === f.key ? ' active' : ''}`}
              aria-pressed={format === f.key}
              onClick={() => setFormat(prev => prev === f.key ? null : f.key)}
            >{f.label}</button>
          ))}
        </div>
      </div>
      <div className="bf-pair">
        <div>
          <label className="bf-label" htmlFor={`${id}-pages-input`}>Pages</label>
          <input
            id={`${id}-pages-input`}
            className="input-field"
            type="tel"
            pattern="[0-9]*"
            autoComplete="off"
            enterKeyHint="done"
            value={pages}
            onChange={e => { markEdited('pages'); setPages(e.target.value.replace(/\D/g, '')); }}
            placeholder="320"
            maxLength={6}
            {...invalid('pages')}
          />
          {errorText('pages')}
        </div>
        <div>
          <label className="bf-label" htmlFor={`${id}-rating-input`}>Rating</label>
          <select
            id={`${id}-rating-input`}
            className="input-field"
            value={rating}
            onChange={e => setRating(e.target.value ? Number(e.target.value) : '')}
            {...invalid('rating')}
          >
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map(r => (
              <option key={r} value={r}>{'★'.repeat(r)}{'☆'.repeat(5 - r)}</option>
            ))}
          </select>
          {errorText('rating')}
        </div>
      </div>

      {status === 'reading' && <div>
        <label className="bf-label" htmlFor={`${id}-current`}>Current page</label>
        <input id={`${id}-current`} className="input-field" inputMode="numeric" enterKeyHint="done" value={currentPage} onChange={e => setCurrentPage(e.target.value.replace(/\D/g, ''))} {...invalid('currentPage')} />
        {errorText('currentPage')}
      </div>}

      {/* Dates — shown for reading and finished */}
      {(status === 'reading' || status === 'finished') && (
        <div className={status === 'finished' ? 'bf-pair' : undefined}>
          <div>
            <label className="bf-label" htmlFor={`${id}-started`}>Date Started</label>
            <input
              id={`${id}-started`}
              className="input-field"
              type="date"
              value={dateStarted}
              max={status === 'finished' ? dateFinished || today : today}
              onChange={e => setDateStarted(e.target.value)}
              {...invalid('dateStarted')}
            />
            {errorText('dateStarted')}
          </div>
          {status === 'finished' && (
            <div>
              <label className="bf-label" htmlFor={`${id}-finished`}>Date Finished *</label>
              <input
                id={`${id}-finished`}
                className="input-field"
                type="date"
                value={dateFinished}
                max={today}
                onChange={e => setDateFinished(e.target.value)}
                {...invalid('date')}
              />
              {errorText('date')}
            </div>
          )}
        </div>
      )}

      {/* Genre */}
      <div>
        <label className="bf-label" htmlFor={`${id}-genre`}>Genre</label>
        <input
          id={`${id}-genre`}
          className="input-field"
          value={genre}
          onChange={e => { markEdited('genre'); genreEdited.current = true; setGenre(e.target.value); }}
          placeholder="e.g. Fiction, Science"
        />
      </div>

      {/* Expandable section for less common fields */}
      <button type="button" className={`bf-more${showMore ? ' is-open' : ''}`} aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
        <Icon name="chevron" size={18} />
        {showMore ? 'Less options' : 'More options (series, tags, language, notes)'}
      </button>

      {showMore && (
        <>
          <div>
            <label className="bf-label" htmlFor={`${id}-isbn`}>ISBN</label>
            <input id={`${id}-isbn`} className="input-field" value={isbn} onChange={e => { markEdited('isbn'); setIsbn(e.target.value); }} autoComplete="off" />
            <button type="button" className="btn-quiet bf-lookup" disabled={isbnLoading} onClick={async () => {
              setIsbnError(null);
              if (!/^(?:\d{9}[\dXx]|\d{13})$/.test(isbn.replace(/[\s-]/g, ''))) { setIsbnError('Enter a 10 or 13 digit ISBN'); return; }
              setIsbnLoading(true);
              // This can take seconds: what was typed meanwhile stays, and a book picked meanwhile (a new set) wins.
              const typedThen = typed.current;
              const ifEmpty = (found: string | null) => (now: string) => now.trim() ? now : found ?? '';
              const ifUnchanged = (before: string, found: string) => (now: string) => now === before ? found : now;
              try {
                const result = await lookupISBN(isbn.trim());
                if (typed.current !== typedThen) return;
                if (!result) { setIsbnError('ISBN not found'); return; }
                selectionSeq.current++;
                ['pages', 'language', 'isbn'].forEach(field => typed.current.delete(field));
                setPages(ifUnchanged(pages, result.pages?.toString() ?? ''));
                setCoverUrl(result.coverUrl ?? '');
                setLanguage(ifUnchanged(language, result.language ?? ''));
                setGenre(ifEmpty(result.genre));
                setDescription(ifEmpty(result.description));
                setTitle(ifEmpty(result.title));
                setAuthor(ifEmpty(result.author));
                setWorkKey(result.key);
                fillSeries(result.series, result.seriesIndex);
                setIsbn(ifUnchanged(isbn, result.isbn ?? isbn.trim()));
              } catch (error) { if (typed.current === typedThen) setIsbnError(error instanceof Error ? error.message : 'ISBN lookup failed'); }
              finally { setIsbnLoading(false); }
            }}>{isbnLoading ? 'Looking up...' : 'Fill from ISBN'}</button>
            {isbnError && <p className="bf-error" role="alert">{isbnError}</p>}
          </div>
          {/* Series */}
          <div>
            <span className="bf-label">Series</span>
            <div className="bf-series">
              <input
                aria-label="Series name"
                className="input-field"
                value={series}
                maxLength={200}
                onChange={e => { seriesEdited.current = true; setSeries(e.target.value); }}
                placeholder="Series name"
                autoComplete="off"
              />
              <input
                aria-label="Book number in series"
                className="input-field"
                inputMode="decimal"
                value={seriesIndex}
                onChange={e => {
                  const v = e.target.value.replace(',', '.');
                  if (/^\d{0,3}(\.\d?)?$/.test(v)) { seriesEdited.current = true; setSeriesIndex(v); }
                }}
                placeholder="No."
                autoComplete="off"
              />
            </div>
          </div>

          {/* Tags */}
          <div>
            <label htmlFor="tag-input" className="bf-label">Tags</label>
            {tags.length > 0 && (
              <div className="bf-tags">
                {tags.map(tag => (
                  <span key={tag} className="bf-tag">
                    <span>{tag}</span>
                    <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => setTags(prev => prev.filter(t => t !== tag))}>
                      <Icon name="close" size={14} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <input
              id="tag-input"
              className="input-field"
              value={tagDraft}
              disabled={tags.length >= MAX_TAGS}
              onChange={e => {
                const v = e.target.value;
                if (!v.includes(',')) { setTagDraft(v); return; }
                const parts = v.split(',');
                addTags(parts.slice(0, -1));
                setTagDraft(parts[parts.length - 1]);
              }}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitDraft(); } }}
              onBlur={commitDraft}
              placeholder={tags.length >= MAX_TAGS ? 'Tag limit reached' : 'Add a tag, press Enter'}
              autoComplete="off"
              enterKeyHint="done"
            />
            {shownSuggestions.length > 0 && (
              <div className="bf-tags bf-tags--suggested">
                {shownSuggestions.map(t => (
                  <button
                    key={t}
                    type="button"
                    className="btn-quiet bf-suggestion"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => { addTags([t]); setTagDraft(''); }}
                  >+ {t}</button>
                ))}
              </div>
            )}
          </div>

          {/* Language */}
          <div>
            <label className="bf-label" htmlFor={`${id}-language`}>Language</label>
            <select id={`${id}-language`} className="input-field" value={language} onChange={e => { markEdited('language'); setLanguage(e.target.value); }}>
              <option value="">—</option>
              {LANGUAGES.map(l => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          {/* Notes */}
          <div>
            <label className="bf-label" htmlFor={`${id}-notes`}>Notes</label>
            <textarea
              id={`${id}-notes`}
              className="input-field bf-notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Thoughts, quotes..."
              rows={3}
            />
          </div>
        </>
      )}

      <div className="bf-submit">
        {saveError && <p className="bf-error" role="alert">{saveError}</p>}
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Saving...' : book ? 'Save' : 'Add Book'}
        </button>
      </div>
    </form>
  );
}
