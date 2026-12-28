import ScreenHeader from './ScreenHeader';
import './Skeleton.css';

/* Stand-ins with the shape of Home and Library, so nothing jumps when the books arrive. */

const block = (name: string) => <div className={`sk-block ${name}`} />;

export function SkeletonHome() {
  return (
    <div aria-busy="true">
      <ScreenHeader title="Reading" />
      <div aria-hidden="true">
        <div className="sk-hero">
          {block('sk-hero__cover')}
          <div className="sk-hero__text">
            {block('sk-hero__title')}
            {block('sk-hero__author')}
            {block('sk-hero__page')}
          </div>
          <div className="sk-slider">{block('sk-slider__line')}</div>
        </div>
        <div className="sk-heading">{block('sk-heading__line')}</div>
        <div className="sk-next">
          {[0, 1, 2].map(i => <div key={i} className="sk-block sk-cover" />)}
        </div>
      </div>
    </div>
  );
}

export function SkeletonLibrary() {
  return (
    <div aria-busy="true">
      <ScreenHeader title="Library" />
      <div aria-hidden="true">
        {block('sk-search')}
        <div className="sk-tabs">
          {[0, 1, 2, 3].map(i => <div key={i} className="sk-block sk-tab" />)}
        </div>
        <div className="sk-grid">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i}>
              {block('sk-cover')}
              {block('sk-grid__title')}
              {block('sk-grid__meta')}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
