import {
  addMoney,
  formatMoneyString,
  isBalancedDoubleEntry,
  roundMoney,
  subtractMoney,
  sumMoney,
} from './money.util';

describe('money.util (Decimal arithmetic)', () => {
  it('avoids binary floating-point rounding errors (0.1 + 0.2 === 0.3)', () => {
    const result = addMoney('0.1', '0.2');
    expect(result.toString()).toBe('0.3');
  });

  it('subtracts and sums exact KES amounts', () => {
    const total = sumMoney(['1500.25', '2499.75', '500.00']);
    expect(formatMoneyString(total)).toBe('4500.00');
    expect(formatMoneyString(subtractMoney(total, '1250.50'))).toBe('3249.50');
  });

  it('rounds using HALF_UP to specified decimal places', () => {
    expect(roundMoney('100.125', 2).toString()).toBe('100.13');
    expect(roundMoney('100.124', 2).toString()).toBe('100.12');
  });

  it('validates balanced double-entry journal lines', () => {
    expect(isBalancedDoubleEntry(['5000.00'], ['3500.00', '1500.00'])).toBe(true);
    expect(isBalancedDoubleEntry(['5000.00'], ['4999.99'])).toBe(false);
    expect(isBalancedDoubleEntry(['0'], ['0'])).toBe(false);
  });
});
