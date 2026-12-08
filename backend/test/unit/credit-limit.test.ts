import { evaluateCreditLimit } from '../../src/utils/credit-limit';

describe('evaluateCreditLimit', () => {
  it('blocks credit when no limit is configured', () => {
    const zero = evaluateCreditLimit({ creditLimit: 0, outstandingBalance: 50_000, creditAmount: 10_000 });
    expect(zero.notConfigured).toBe(true);
    expect(zero.enforced).toBe(true);
    expect(zero.allowed).toBe(false);
    const missing = evaluateCreditLimit({ creditLimit: null, outstandingBalance: 0, creditAmount: 10_000 });
    expect(missing.notConfigured).toBe(true);
    expect(missing.allowed).toBe(false);
  });

  it('never allows a missing-limit sale, even with an override flag', () => {
    const result = evaluateCreditLimit({ creditLimit: 0, outstandingBalance: 0, creditAmount: 10_000, overrideAllowed: true });
    expect(result.notConfigured).toBe(true);
    expect(result.allowed).toBe(false);
  });

  it('allows a credit sale within the limit and reports available credit', () => {
    const result = evaluateCreditLimit({ creditLimit: 45_000, outstandingBalance: 10_000, creditAmount: 5_000 });
    expect(result.enforced).toBe(true);
    expect(result.exceeds).toBe(false);
    expect(result.allowed).toBe(true);
    expect(result.available).toBe(35_000);
    expect(result.projected).toBe(15_000);
  });

  it('blocks a sale that exceeds the limit and reports the excess', () => {
    const result = evaluateCreditLimit({ creditLimit: 45_000, outstandingBalance: 417_000, creditAmount: 10_000 });
    expect(result.exceeds).toBe(true);
    expect(result.allowed).toBe(false);
    expect(result.projected).toBe(427_000);
    expect(result.excess).toBe(382_000);
  });

  it('allows an authorized override above the limit', () => {
    const result = evaluateCreditLimit({
      creditLimit: 45_000,
      outstandingBalance: 417_000,
      creditAmount: 10_000,
      overrideAllowed: true,
    });
    expect(result.exceeds).toBe(true);
    expect(result.allowed).toBe(true);
  });

  it('allows an exact-limit sale', () => {
    const result = evaluateCreditLimit({ creditLimit: 45_000, outstandingBalance: 40_000, creditAmount: 5_000 });
    expect(result.exceeds).toBe(false);
    expect(result.allowed).toBe(true);
  });

  it('rounds monetary values to two decimals', () => {
    const result = evaluateCreditLimit({ creditLimit: 100, outstandingBalance: 99.999, creditAmount: 0.002 });
    expect(result.projected).toBe(100);
  });
});
