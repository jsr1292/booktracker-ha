/**
 * Auth layer — JWT token management + API auth calls.
 * Tokens stored in localStorage.
 */

import type { Book } from '../types';
import { normalizeBook } from './bookFields';
import type { GoogleBook, LookupConfig } from './googleBooks';
import type { LogEntry } from './readingLog';

const TOKEN_KEY = 'booktracker_token';
const USERNAME_KEY = 'booktracker_username';

// ── Token helpers ─────────────────────────────────────────────────────────

function storeToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USERNAME_KEY);
}

export function isLoggedIn(): boolean {
  const token = getToken();
  if (!token) return false;
  try {
    const payload = decodeJWT(token);
    if (!payload) return false;
    // Check expiration
    if (payload.exp && payload.exp * 1000 < Date.now()) {
      clearToken();
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getUsername(): string | null {
  // Try stored username first
  const stored = localStorage.getItem(USERNAME_KEY);
  if (stored) return stored;
  // Decode from token
  const token = getToken();
  if (!token) return null;
  const payload = decodeJWT(token);
  return payload?.username ?? null;
}

function storeUsername(username: string): void {
  localStorage.setItem(USERNAME_KEY, username);
}

// ── JWT decode (no external dep) ────────────────────────────────────────────

function decodeJWT(token: string): { userId?: number; username?: string; exp?: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload;
  } catch {
    return null;
  }
}

// ── API base URL ───────────────────────────────────────────────────────────

function apiBase(): string {
  // In dev (Vite), proxy /api to backend; in prod, same origin
  return '';
}

// ── Auth API calls ─────────────────────────────────────────────────────────

interface AuthResponse {
  token: string;
  userId?: number;
  user?: { id: number; username: string };
}

interface APIError {
  error: string;
}

// ── 401 handler (token expiry mid-session) ──────────────────────────────────

let onAuthExpired: (() => void) | null = null;

/** Register a callback for when a 401 is detected */
export function setOnAuthExpired(cb: () => void): void {
  onAuthExpired = cb;
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string> || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try { res = await fetch(`${apiBase()}${path}`, { ...options, headers }); }
  catch { throw new Error("Can't reach the server. Check your connection and try again."); } // browsers only say "Load failed"

  // Auto-logout on 401 (token expired or invalid)
  if (res.status === 401 && token) {
    clearToken();
    onAuthExpired?.();
    throw new Error('Session expired. Please log in again.');
  }

  if (res.status === 204) {
    return {} as T;
  }

  const data = await res.json() as T & APIError;
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function register(username: string, password: string): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  storeToken(data.token);
  storeUsername(username);
  return data;
}

export async function login(username: string, password: string): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  storeToken(data.token);
  storeUsername(username);
  return data;
}

export function logout(): void {
  clearToken();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<{ token: string; message: string }> {
  return apiFetch<{ token: string; message: string }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

// ── Book API calls (used by sync layer) ───────────────────────────────────

export interface ServerBook extends Omit<Book, 'id'> {
  id: number;
}

export async function fetchServerBooks(): Promise<ServerBook[]> {
  const books: ServerBook[] = [];
  const limit = 500;
  for (let offset = 0; ; offset += limit) {
    const page = await apiFetch<ServerBook[]>(`/api/books?limit=${limit}&offset=${offset}`);
    books.push(...page.map(normalizeBook));
    if (page.length < limit) return books;
  }
}

export async function createServerBook(book: Omit<Book, 'id' | 'created_at' | 'updated_at'>): Promise<ServerBook> {
  return normalizeBook(await apiFetch<ServerBook>('/api/books', {
    method: 'POST',
    body: JSON.stringify(book),
  }));
}

export async function updateServerBook(id: number, book: Partial<Book>): Promise<ServerBook> {
  return normalizeBook(await apiFetch<ServerBook>(`/api/books/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(book),
  }));
}

export async function deleteServerBook(id: number): Promise<void> {
  await apiFetch(`/api/books/${id}`, { method: 'DELETE' });
}

export async function fetchServerBook(id: number): Promise<ServerBook> {
  return normalizeBook(await apiFetch<ServerBook>(`/api/books/${id}`));
}

export async function fetchServerStats(): Promise<Record<string, unknown>> {
  return apiFetch<Record<string, unknown>>('/api/stats');
}

export function fetchReadingLog(): Promise<LogEntry[]> {
  return apiFetch<LogEntry[]>('/api/reading-log');
}

export async function fetchReadingGoal(): Promise<{ reading_goal: number }> {
  return apiFetch<{ reading_goal: number }>('/api/settings');
}

export async function updateReadingGoal(reading_goal: number): Promise<{ reading_goal: number }> {
  return apiFetch<{ reading_goal: number }>('/api/settings', {
    method: 'PATCH', body: JSON.stringify({ reading_goal }),
  });
}

// Book lookup proxy. The browser only supplies its normal session token.
export function fetchLookupConfig(signal?: AbortSignal): Promise<LookupConfig> {
  return apiFetch('/api/lookup/config', { signal });
}

export function fetchGoogleIsbn(isbn: string, signal?: AbortSignal): Promise<{ book: GoogleBook | null }> {
  return apiFetch(`/api/lookup/google/isbn/${encodeURIComponent(isbn)}`, { signal });
}

export function fetchGoogleSearch(query: string, signal?: AbortSignal): Promise<{ books: GoogleBook[] }> {
  return apiFetch(`/api/lookup/google/search?q=${encodeURIComponent(query)}`, { signal });
}
