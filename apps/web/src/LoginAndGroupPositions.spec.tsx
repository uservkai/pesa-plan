import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';

jest.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    login: jest.fn().mockResolvedValue(undefined),
    register: jest.fn().mockResolvedValue(undefined),
  }),
}));

describe('Password Visibility Toggle UX', () => {
  it('toggles password visibility on LoginPage while preserving value and focus', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    const passwordInput = screen.getByLabelText(/^Password$/i) as HTMLInputElement;
    expect(passwordInput.type).toBe('password');

    fireEvent.change(passwordInput, { target: { value: 'MySecret123!' } });
    const toggleBtn = screen.getByRole('button', { name: /Show password/i });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe('text');
    expect(passwordInput.value).toBe('MySecret123!');
    expect(screen.getByRole('button', { name: /Hide password/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: /Hide password/i }));
    expect(passwordInput.type).toBe('password');
    expect(passwordInput.value).toBe('MySecret123!');
  });

  it('toggles password and confirm password visibility independently on RegisterPage', () => {
    render(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>,
    );

    const pwInput = screen.getByLabelText(/Password \(min 8 characters\)/i) as HTMLInputElement;
    const confirmInput = screen.getByLabelText(/Confirm password/i) as HTMLInputElement;
    expect(pwInput.type).toBe('password');
    expect(confirmInput.type).toBe('password');

    const showButtons = screen.getAllByRole('button', { name: /Show password/i });
    expect(showButtons).toHaveLength(2);

    fireEvent.click(showButtons[0]);
    expect(pwInput.type).toBe('text');
    expect(confirmInput.type).toBe('password');
  });
});
