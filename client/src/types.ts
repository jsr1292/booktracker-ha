export interface PastRead {
  date_started: string | null;
  date_finished: string;
  rating: number | null;
}

export interface Book {
  id?: number; // auto-increment — undefined before insert
  title: string;
  author?: string | null;
  date_finished?: string | null; // NOTE: undefined means not yet set, null means explicitly cleared
  pages?: number | null;
  rating?: number | null;
  genre?: string | null;
  language?: string | null;
  status: 'reading' | 'finished' | 'abandoned' | 'planned';
  date_started?: string | null;
  cover_url?: string | null;
  description?: string | null;
  notes?: string | null;
  created_at: string;
  planned_date?: string | null;
  updated_at: string;
  current_page?: number | null;
  isbn?: string | null;
  openlibrary_key?: string | null;
  format?: 'paper' | 'ebook' | 'audio' | null;
  series?: string | null;
  series_index?: number | null;
  tags?: string[];
  past_reads?: PastRead[];
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  category?: string;
  unlocked: boolean;
  unlocked_at: string | null;
  progress: number;
  target: number;
  unit: string;
}

export interface Stats {
  total_books: number;
  total_finished: number;
  total_reads: number;
  rereads_count: number;
  currently_reading: number;
  total_pages: number;
  mind_sharpness: number;
  achievements: Achievement[];
  books_per_month: { month: string; count: number }[];
  genre_distribution: { genre: string; count: number }[];
  avg_rating_over_time: { month: string; avg_rating: number }[];
  global_avg_rating: number | null;
  reading_streak: number;
  current_streak: number;
  avg_pages: number;
  avg_days_to_finish: number | null;
  reading_goal?: number;
  reading_goal_progress?: number;
  pages_per_month?: { month: string; total: number }[];
  rating_distribution?: { rating: number; count: number }[];
  pace_over_time?: { month: string; avg_days: number }[];
  reading_calendar?: { date: string; count: number }[];
}
