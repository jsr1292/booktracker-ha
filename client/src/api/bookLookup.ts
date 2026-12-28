/** Source-independent lookup for the add-a-book form. */
import { lookupByIsbn, searchByTitle } from '../lib/bookSources';

export type BookSource = 'google' | 'openLibrary' | 'bne' | 'apple';

export interface BookResult {
  // Optional for existing callers constructing picks; all new lookups set it.
  source?: BookSource;
  key: string | null;
  description: string | null;
  title: string;
  author: string;
  pages: number | null;
  genre: string | null;
  coverUrl: string | null;
  isbn: string | null;
  language: string | null;
  series?: string | null;
  seriesIndex?: number | null;
}

export async function lookupISBN(isbn: string): Promise<BookResult | null> {
  return lookupByIsbn(isbn);
}

export async function searchBooks(query: string): Promise<BookResult[]> {
  return searchByTitle(query);
}
