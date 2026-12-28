import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import Icon, { type IconName } from './Icon';
afterEach(cleanup);
test('all icons use the hidden 24px stroke grid', () => {
  const names: IconName[] = ['home','library','discover','stats','plus','user','filter','more','back','chevron','search','scan','close','check','offline','star','grid','list'];
  const { container } = render(<>{names.map(name => <Icon key={name} name={name} />)}</>);
  expect(container.querySelectorAll('svg')).toHaveLength(names.length);
  container.querySelectorAll('svg').forEach(svg => {
    expect(svg.getAttribute('aria-hidden')).toBe('true'); expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.getAttribute('stroke-width')).toBe('1.8'); expect(svg.children.length).toBeGreaterThan(0);
  });
});
