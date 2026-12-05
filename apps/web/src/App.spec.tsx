import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

describe('Pesa-plan Web Foundation Shell', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('renders navigation shell and displays connected API readiness', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'ok',
        service: 'pesa-plan-api',
        version: '0.1.0',
        database: 'connected',
        defaultCurrency: 'KES',
        timezone: 'Africa/Nairobi',
        timestamp: '2026-12-05T07:30:00.000Z',
      }),
    } as Response);

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    expect(screen.getByText('Pesa-plan')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Dashboard/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('OK')).toBeInTheDocument();
      expect(screen.getByText('CONNECTED')).toBeInTheDocument();
    });
    expect(screen.getByText('KES')).toBeInTheDocument();
  });

  it('displays clear error alert when API is unreachable', async () => {
    globalThis.fetch = jest.fn().mockRejectedValue(new Error('Network offline'));

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/API unreachable: Network offline/i);
    });
  });
});
