import { describe, expect, it } from 'vitest';
import { formatUnitPrice } from './format';

describe('formatUnitPrice', () => {
  it('quita los ceros sobrantes y deja al menos dos decimales', () => {
    expect(formatUnitPrice('200.0000', 'USD')).toBe('$200');
    expect(formatUnitPrice('15.5000', 'USD')).toBe('$15,50');
    expect(formatUnitPrice('0.3333', 'USD')).toBe('$0,3333');
    expect(formatUnitPrice('1250.1200', 'USD')).toBe('$1.250,12');
    expect(formatUnitPrice(null, 'USD')).toBe('—');
  });
});
