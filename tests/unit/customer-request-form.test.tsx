import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';

const createCustomerRequest = vi.fn();
const push = vi.fn();

vi.mock('@/lib/actions/create-customer-request', () => ({
  createCustomerRequest: (fd: FormData) => createCustomerRequest(fd),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { CustomerRequestForm } from '@/components/customer/customer-request-form';

const prefill = {
  full_name: 'Ada Obi',
  phone: '08012345678',
  email: 'ada@example.com',
  lga: 'Ado-Ekiti',
  pickup_address: '12 Market Road',
};

const val = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const set = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function fillRequired() {
  set(/Waste Type/, 'HOUSEHOLD');
  set(/Estimated Quantity/, '3 bags');
  set(/Preferred Pickup Date/, '2099-01-01');
  set(/Preferred Pickup Time/, 'Morning (8am-12pm)');
}

beforeEach(() => {
  cleanup();
  createCustomerRequest.mockReset();
  push.mockReset();
});

describe('CustomerRequestForm', () => {
  it('renders pre-filled values that are editable', () => {
    render(<CustomerRequestForm prefill={prefill} />);
    expect(val('Email Address (optional)')).toBe('ada@example.com');
    expect(val(/Full Name/)).toBe('Ada Obi');
    expect(val(/Phone Number/)).toBe('08012345678');
    expect(val(/Pickup Address/)).toBe('12 Market Road');
    expect(val(/Local Government Area/)).toBe('Ado-Ekiti');
    set(/Full Name/, 'Ada Edited');
    expect(val(/Full Name/)).toBe('Ada Edited');
  });

  it('submits edited values with no customer_id and redirects without a token', async () => {
    createCustomerRequest.mockResolvedValue({
      success: true,
      request_number: 'CC-1',
      tracking_token: 'secret-token',
    });
    render(<CustomerRequestForm prefill={prefill} />);
    set(/Full Name/, 'Ada Edited');
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: /submit request/i }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const fd = createCustomerRequest.mock.calls[0][0] as FormData;
    expect(fd.get('full_name')).toBe('Ada Edited');
    expect(fd.get('phone')).toBe('08012345678');
    expect(fd.get('lga')).toBe('Ado-Ekiti');
    expect(fd.has('customer_id')).toBe(false);
    const url = push.mock.calls[0][0] as string;
    expect(url).toBe('/customer/requests?created=CC-1');
    expect(url).not.toContain('secret-token');
  });

  it('shows validation errors and does not submit', async () => {
    render(<CustomerRequestForm prefill={prefill} />);
    fireEvent.click(screen.getByRole('button', { name: /submit request/i }));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(createCustomerRequest).not.toHaveBeenCalled();
  });

  it('shows field and root server errors', async () => {
    createCustomerRequest.mockResolvedValueOnce({
      success: false,
      fieldErrors: { phone: 'Enter a valid Nigerian phone number' },
    });
    render(<CustomerRequestForm prefill={prefill} />);
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: /submit request/i }));
    await waitFor(() =>
      expect(screen.getByText('Enter a valid Nigerian phone number')).toBeTruthy()
    );
    createCustomerRequest.mockResolvedValueOnce({ success: false, error: 'Something broke' });
    const again = await screen.findByRole('button', { name: /submit request/i });
    fireEvent.click(again);
    await waitFor(() => expect(screen.getByText('Something broke')).toBeTruthy());
    expect(push).not.toHaveBeenCalled();
  });
});
