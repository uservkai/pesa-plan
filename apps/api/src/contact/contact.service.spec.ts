import { ContactService } from './contact.service';

describe('ContactService', () => {
  it('persists a sanitized contact submission and returns confirmation', async () => {
    const createMock = jest.fn().mockResolvedValue({
      id: 'c-1',
      status: 'NEW',
      createdAt: new Date('2026-12-10T11:30:00.000Z'),
    });
    const prisma = {
      contactSubmission: { create: createMock },
    };

    const service = new ContactService(prisma as never);
    const result = await service.createSubmission(
      {
        fullName: '  Amina Wanjiku  ',
        email: '  Amina@Example.COM ',
        subject: '  Chama enquiry ',
        message: '  We would like to learn more about setting up our chama.  ',
      },
      {
        ipAddress: '197.0.0.1',
        userAgent: 'Mozilla/5.0',
      },
    );

    expect(createMock).toHaveBeenCalledWith({
      data: {
        fullName: 'Amina Wanjiku',
        email: 'amina@example.com',
        subject: 'Chama enquiry',
        message: 'We would like to learn more about setting up our chama.',
        ipAddress: '197.0.0.1',
        userAgent: 'Mozilla/5.0',
      },
      select: {
        id: true,
        status: true,
        createdAt: true,
      },
    });
    expect(result.id).toBe('c-1');
    expect(result.status).toBe('NEW');
    expect(result.message).toMatch(/Thank you for contacting Pesa-plan/i);
  });

  it('propagates persistence errors without returning a false confirmation', async () => {
    const createMock = jest.fn().mockRejectedValue(new Error('Database unavailable'));
    const prisma = {
      contactSubmission: { create: createMock },
    };

    const service = new ContactService(prisma as never);
    await expect(
      service.createSubmission(
        {
          fullName: 'Amina Wanjiku',
          email: 'amina@example.com',
          subject: 'Chama enquiry',
          message: 'We would like to learn more about setting up our chama.',
        },
        {},
      ),
    ).rejects.toThrow('Database unavailable');
  });
});
