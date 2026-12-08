import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';

function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const val = record[key];
      if (val !== undefined) {
        sorted[key] = canonicalize(val);
      }
    }
    return sorted;
  }
  return value;
}

@Injectable()
export class IdempotencyService {
  computeRequestHash(payload: unknown): string {
    const serialized = JSON.stringify(canonicalize(payload));
    return createHash('sha256').update(serialized).digest('hex');
  }

  async executeInTx<T>(
    tx: Prisma.TransactionClient,
    params: {
      financialAccountId: string;
      scope: string;
      idempotencyKey?: string | null;
      payload: unknown;
      operation: () => Promise<T>;
    },
  ): Promise<T> {
    const key = params.idempotencyKey?.trim();
    if (!key || !tx?.idempotencyRecord) {
      return params.operation();
    }

    const requestHash = this.computeRequestHash(params.payload);
    const existing = await tx.idempotencyRecord.findUnique({
      where: {
        financialAccountId_scope_idempotencyKey: {
          financialAccountId: params.financialAccountId,
          scope: params.scope,
          idempotencyKey: key,
        },
      },
    });

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          `Idempotency key "${key}" was already used with a different request payload.`,
        );
      }
      return existing.responseBody as T;
    }

    const result = await params.operation();

    await tx.idempotencyRecord.create({
      data: {
        financialAccountId: params.financialAccountId,
        scope: params.scope,
        idempotencyKey: key,
        requestHash,
        statusCode: 200,
        responseBody: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue,
      },
    });

    return result;
  }
}
