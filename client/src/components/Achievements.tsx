import { useState } from 'react';
import type { Achievement, Stats } from '../types';
import Icon from './Icon';
import './Achievements.css';

interface Props { stats: Stats; }

const ICONS: Record<string, string> = {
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
};

// Category names carry an emoji from the data; only award icons are shown.
const plain = (category: string) => category.replace(/^[^\p{L}\p{N}]+/u, '');
const share = (a: Achievement) => (a.target > 0 ? Math.min(a.progress / a.target, 1) : 0);

function Award({ award }: { award: Achievement }) {
  return (
    <li className={`st-award${award.unlocked ? '' : ' is-locked'}`}>
      <span className="st-award__icon" aria-hidden="true">{ICONS[award.id] ?? '🏅'}</span>
      <div className="st-award__text">
        <span className="st-award__name">{award.name}</span>
        <span className="st-award__meta">{award.description}</span>
        {!award.unlocked && (
          <span className="st-award__progress">
            <span className="st-award__track" aria-hidden="true"><span style={{ width: `${share(award) * 100}%` }} /></span>
            <span className="st-award__meta">{award.progress.toLocaleString('en-US')}/{award.target.toLocaleString('en-US')}{award.unit === '%' ? '%' : ` ${award.unit}`}</span>
          </span>
        )}
      </div>
      {award.unlocked && <span className="st-award__done" role="img" aria-label="Unlocked"><Icon name="check" size={18} /></span>}
    </li>
  );
}

export default function Achievements({ stats }: Props) {
  const [open, setOpen] = useState<string[]>([]);
  const { achievements } = stats;
  const closest = achievements.filter(a => !a.unlocked).sort((a, b) => share(b) - share(a)).slice(0, 2);
  const categories = new Map<string, Achievement[]>();
  for (const a of achievements) {
    const category = plain(a.category || 'General');
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category)!.push(a);
  }

  return (
    <div className="st-awards">
      <p className="st-awards__count">{achievements.filter(a => a.unlocked).length} of {achievements.length} unlocked</p>
      {closest.length > 0 && (
        <section>
          <h2>Closest to unlocking</h2>
          <ul aria-label="Closest to unlocking">{closest.map(a => <Award key={a.id} award={a} />)}</ul>
        </section>
      )}
      <section>
        <h2>All awards</h2>
        {[...categories].map(([category, awards]) => {
          const expanded = open.includes(category);
          return (
            <div className="st-awards__category" key={category}>
              <button type="button" className="st-awards__toggle" aria-expanded={expanded}
                onClick={() => setOpen(expanded ? open.filter(c => c !== category) : [...open, category])}>
                <span className="st-awards__label">{category}</span>{' '}
                <span className="st-awards__value">{awards.filter(a => a.unlocked).length}/{awards.length}</span>
                <Icon name="chevron" size={17} />
              </button>
              {expanded && <ul>{awards.map(a => <Award key={a.id} award={a} />)}</ul>}
            </div>
          );
        })}
      </section>
    </div>
  );
}
