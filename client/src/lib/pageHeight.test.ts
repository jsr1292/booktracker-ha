import { describe, expect, test } from 'vitest';
import { pageHeight } from './pageHeight';

const iPhone12Pro = { screenWidth: 390, screenHeight: 844, width: 390, installed: true };

describe('pageHeight', () => {
  test('an installed app laid out one status bar short gets the whole screen', () => {
    expect(pageHeight({ ...iPhone12Pro, visible: 797 })).toBe(844);
    expect(pageHeight({ screenWidth: 440, screenHeight: 956, width: 440, installed: true, visible: 894 })).toBe(956);
  });

  test('it also gets the whole screen when a slightly taller page already pushed the limit up', () => {
    expect(pageHeight({ ...iPhone12Pro, visible: 802 })).toBe(844);
    expect(pageHeight({ ...iPhone12Pro, visible: 843.5 })).toBe(844);
  });

  test('a full-height app keeps its height', () => {
    expect(pageHeight({ ...iPhone12Pro, visible: 844 })).toBe(844);
  });

  test('an open keyboard still shortens the page', () => {
    expect(pageHeight({ ...iPhone12Pro, visible: 508 })).toBe(508);
  });

  test('a browser tab keeps the height the browser gives, toolbars left out', () => {
    expect(pageHeight({ ...iPhone12Pro, installed: false, visible: 780 })).toBe(780);
  });

  test('only a gap the size of a status bar counts', () => {
    expect(pageHeight({ ...iPhone12Pro, visible: 764 })).toBe(844);
    expect(pageHeight({ ...iPhone12Pro, visible: 763 })).toBe(763);
  });

  test('an iPad window narrower than the screen keeps its height', () => {
    expect(pageHeight({ screenWidth: 1024, screenHeight: 1366, width: 700, installed: true, visible: 1300 })).toBe(1300);
  });
});
