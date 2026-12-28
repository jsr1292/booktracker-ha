import { expect, test } from 'vitest';
import { normalizeTitle, sameBook } from './bookMatch';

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
