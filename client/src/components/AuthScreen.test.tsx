import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
vi.mock('../lib/auth', () => ({ login: vi.fn().mockRejectedValue(new Error('Invalid credentials')), register: vi.fn() }));
import AuthScreen from './AuthScreen';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({ registrationEnabled: false }) }));
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('fields are labelled for password managers, and errors are announced', async () => {
  render(<AuthScreen onAuthenticated={vi.fn()} onOfflineMode={vi.fn()} />);
  const user = screen.getByLabelText('Username');
  const password = screen.getByLabelText('Password');
  expect(user.getAttribute('autocomplete')).toBe('username');
  expect(password.getAttribute('autocomplete')).toBe('current-password');
  fireEvent.change(user, { target: { value: 'someone' } });
  fireEvent.change(password, { target: { value: 'password1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Invalid credentials');
});

test('password visibility toggles and the offline option works', () => {
  const offline = vi.fn();
  render(<AuthScreen onAuthenticated={vi.fn()} onOfflineMode={offline} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(screen.getByLabelText('Password').getAttribute('type')).toBe('text');
  expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Continue offline' }));
  expect(offline).toHaveBeenCalled();
});
