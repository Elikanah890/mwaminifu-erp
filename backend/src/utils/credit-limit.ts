export interface CreditLimitEvaluationInput {
  creditLimit?: number | null;
  outstandingBalance: number;
  creditAmount: number;
  overrideAllowed?: boolean;
}

export interface CreditLimitEvaluation {
  enforced: boolean;
  exceeds: boolean;
  allowed: boolean;
  limit: number;
  projected: number;
  available: number;
  excess: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Credit-limit rule shared by the POS and the backend sale service.
 * A limit of 0 (or missing) means "no limit configured" and preserves the
 * existing behaviour for customers without a credit limit.
 */
export function evaluateCreditLimit(input: CreditLimitEvaluationInput): CreditLimitEvaluation {
  const limit = input.creditLimit && input.creditLimit > 0 ? input.creditLimit : 0;
  const projected = round2((input.outstandingBalance || 0) + (input.creditAmount || 0));
  if (limit === 0) {
    return { enforced: false, exceeds: false, allowed: true, limit: 0, projected, available: Number.POSITIVE_INFINITY, excess: 0 };
  }
  const available = round2(Math.max(0, limit - (input.outstandingBalance || 0)));
  const exceeds = projected > limit + 0.005;
  return {
    enforced: true,
    exceeds,
    allowed: !exceeds || input.overrideAllowed === true,
    limit,
    projected,
    available,
    excess: exceeds ? round2(projected - limit) : 0,
  };
}
