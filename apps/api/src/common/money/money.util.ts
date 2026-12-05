import Decimal from 'decimal.js';

/**
 * Configures global Decimal.js precision and rounding policy for financial math.
 * Never use native JS floating-point arithmetic for monetary values.
 */
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = Decimal.Value;

export function toDecimal(value: MoneyInput): Decimal {
  return new Decimal(value);
}

export function addMoney(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).plus(toDecimal(b));
}

export function subtractMoney(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).minus(toDecimal(b));
}

export function sumMoney(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, value) => acc.plus(toDecimal(value)), new Decimal(0));
}

export function roundMoney(value: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(value).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}

export function formatMoneyString(value: MoneyInput, decimalPlaces = 2): string {
  return roundMoney(value, decimalPlaces).toFixed(decimalPlaces);
}

export function isBalancedDoubleEntry(debits: MoneyInput[], credits: MoneyInput[]): boolean {
  const totalDebits = sumMoney(debits);
  const totalCredits = sumMoney(credits);
  return totalDebits.greaterThan(0) && totalDebits.equals(totalCredits);
}
