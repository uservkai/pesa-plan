import { ConflictException } from '@nestjs/common';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyService', () => {
  let service: IdempotencyService;
  let mockTx: any;

  beforeEach(() => {
    service = new IdempotencyService();
    mockTx = {
      idempotencyRecord: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };
  });

  it('executes operation once and returns cached response on retry with same key and payload', async () => {
    const payload = { amount: '1500.00', paymentMethod: 'MPESA' };
    const requestHash = service.computeRequestHash(payload);
    const operation = jest.fn().mockResolvedValue({ id: 'ct-1', amount: '1500.00' });

    mockTx.idempotencyRecord.findUnique.mockResolvedValueOnce(null);
    const first = await service.executeInTx(mockTx, {
      financialAccountId: 'acct-1',
      scope: 'FUNDRAISING_CONTRIBUTION',
      idempotencyKey: 'key-123',
      payload,
      operation,
    });

    expect(first).toEqual({ id: 'ct-1', amount: '1500.00' });
    expect(operation).toHaveBeenCalledTimes(1);
    expect(mockTx.idempotencyRecord.create).toHaveBeenCalledTimes(1);

    mockTx.idempotencyRecord.findUnique.mockResolvedValueOnce({
      id: 'rec-1',
      requestHash,
      responseBody: { id: 'ct-1', amount: '1500.00' },
    });
    const retry = await service.executeInTx(mockTx, {
      financialAccountId: 'acct-1',
      scope: 'FUNDRAISING_CONTRIBUTION',
      idempotencyKey: 'key-123',
      payload,
      operation,
    });

    expect(retry).toEqual({ id: 'ct-1', amount: '1500.00' });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('throws ConflictException when reusing an idempotency key with a different payload', async () => {
    const originalHash = service.computeRequestHash({ amount: '1500.00' });
    mockTx.idempotencyRecord.findUnique.mockResolvedValueOnce({
      id: 'rec-1',
      requestHash: originalHash,
      responseBody: { id: 'ct-1' },
    });

    const operation = jest.fn();
    await expect(
      service.executeInTx(mockTx, {
        financialAccountId: 'acct-1',
        scope: 'FUNDRAISING_CONTRIBUTION',
        idempotencyKey: 'key-123',
        payload: { amount: '2000.00' },
        operation,
      }),
    ).rejects.toThrow(ConflictException);
    expect(operation).not.toHaveBeenCalled();
  });

  it('does not persist an idempotency record when the operation fails', async () => {
    mockTx.idempotencyRecord.findUnique.mockResolvedValueOnce(null);
    const operation = jest.fn().mockRejectedValue(new Error('DB timeout'));

    await expect(
      service.executeInTx(mockTx, {
        financialAccountId: 'acct-1',
        scope: 'FUNDRAISING_CONTRIBUTION',
        idempotencyKey: 'key-fail',
        payload: { amount: '500.00' },
        operation,
      }),
    ).rejects.toThrow('DB timeout');

    expect(mockTx.idempotencyRecord.create).not.toHaveBeenCalled();
  });
});
