/** The only emoji in the app: one per award, shown in Stats and in the "unlocked" toast. */
export const ICONS: Record<string, string> = {
  first_steps: '👶', bookworm: '🐛', speed_reader: '⚡', quarter_century: '🏛️',
  half_century: '🎖️', century_club: '💯', double_century: '👑',
  page_turner: '📄', marathon_reader: '🏃', page_10k: '📚',
  page_25k: '🏔️', page_50k: '🗻',
  streak_starter: '🔥', consistent_reader: '📅', half_year_streak: '💥', year_round: '💎',
  rating_enthusiast: '⭐', rating_pro: '🎭', rating_master: '🌟', five_star_only: '🎯',
  genre_explorer: '🗺️', genre_master: '🧭', genre_king: '🌈',
  author_explorer: '👤', author_collector: '👥',
  tome_reader: '📏', war_and_peace: '🏋️', planned_reader: '📋', collector: '📚', library: '🏛️',
  speed_demon: '⚡', slow_burn: '🐢', marathon_month: '🏃',
  completionist: '💎', genre_specialist: '🎯',
  short_and_sweet: '🍬', heavy_hitter: '💪', epic_saga: '🏔️',
  scholar: '🎓', librarian: '📚', master_library: '👑',
};

export const awardIcon = (id: string): string => ICONS[id] ?? '🏅';
