import { expect, test } from 'vitest';
import { matchesFor, normalizeTitle, sameBook } from './bookMatch';

test('normalizes accents, case, punctuation and subtitle or series tails', () => {
  expect(normalizeTitle(' ¡REÍNA roja! (Antonia Scott 1) ')).toBe('reina roja');
  expect(normalizeTitle('Reina roja: una novela')).toBe('reina roja');
});

test('matches reordered authors and requires a shared word of at least three letters', () => {
  const book = { title: 'Reina roja', author: 'Gómez-Jurado, Juan' };
  expect(sameBook(book, { title: 'REINA ROJA (1)', author: 'Juan Gómez-Jurado' })).toBe(true);
  expect(sameBook(book, { title: 'Reina roja', author: 'Jane Smith' })).toBe(false);
  expect(sameBook({ title: 'Book', author: 'Al Li' }, { title: 'Book', author: 'Al Xu' })).toBe(false);
  expect(sameBook(book, { ...book, title: 'Reina azul' })).toBe(false);
});

test('a shared first name alone is not the same author', () => {
  const by = (author: string) => ({ title: 'Adolescencia', author });
  expect(sameBook(by('Juan Pérez'), by('Juan Gómez-Jurado'))).toBe(false);
  expect(sameBook(by('Juan Gómez-Jurado'), by('Gómez-Jurado, Juan'))).toBe(true);
  expect(sameBook(by('J. K. Rowling'), by('Joanne Rowling'))).toBe(true);
  expect(sameBook(by('Homer'), by('Homer'))).toBe(true);
});

test.each(['summary', 'pack', 'graphic novel', 'resumen', 'novela gráfica', 'guía de lectura'])(
  'does not merge a %s hidden in a discarded title suffix', suffix => {
    expect(sameBook({ title: 'Reina roja', author: 'Juan Gómez' },
      { title: `Reina roja: ${suffix}`, author: 'Juan Gómez' })).toBe(false);
  },
);

const zahn = (title: string) => ({ title, author: 'Timothy Zahn' });

test('two different subtitles are two books, but one missing subtitle is not a difference', () => {
  expect(sameBook(zahn('Star Wars: Thrawn'), zahn('Star Wars: Heir to the Empire'))).toBe(false);
  expect(sameBook(zahn('Star Wars: Thrawn'), zahn('STAR WARS : Thrawn (Canon)'))).toBe(true);
  const harari = { title: 'Sapiens', author: 'Yuval Noah Harari' };
  expect(sameBook(harari, { ...harari, title: 'Sapiens: A Brief History of Humankind' })).toBe(true);
});

test('two volume numbers in brackets are two books', () => {
  const saga = (title: string) => ({ title, author: 'Brian K. Vaughan' });
  expect(sameBook(saga('Saga (Volume 1)'), saga('Saga (Volume 2)'))).toBe(false);
  expect(sameBook(saga('Saga (Volume 1)'), saga('Saga (1)'))).toBe(true);
  expect(sameBook(saga('Saga (Volume 1)'), saga('Saga (2012 edition)'))).toBe(true);
  expect(sameBook(saga('Saga (Volume 1)'), saga('Saga'))).toBe(true);
});

test('a shared surname is not enough when both first names are known', () => {
  expect(sameBook({ title: 'Dune', author: 'Frank Herbert' }, { title: 'Dune: House Atreides', author: 'Brian Herbert & Kevin J. Anderson' })).toBe(false);
  expect(sameBook({ title: 'Good Omens', author: 'Neil Gaiman & Terry Pratchett' }, { title: 'Good Omens', author: 'Terry Pratchett' })).toBe(true);
});

test('the exact title wins over one with a subtitle, and several subtitles alone match nothing', () => {
  const books = ['Star Wars: Thrawn', 'Star Wars', 'Star Wars: Heir to the Empire'].map(zahn);
  expect(matchesFor(zahn('Star Wars'), books)).toEqual([books[1]]);
  expect(matchesFor(zahn('Star Wars'), [books[0], books[2]])).toEqual([]);
  expect(matchesFor(zahn('Star Wars'), [books[0]])).toEqual([books[0]]);
});
