import type { PoolIntegrityAssessment } from "./costwall-math";
import { formatCompactUsd, formatSignedUsd, formatUsdPrice } from "./format";

export const SPOOF_SUPPRESSED_USD_LABEL = "Suppressed";

export type PoolIntegrityLike = Pick<
  PoolIntegrityAssessment,
  "isIlliquidOrSuspectedSpoof"
> & {
  isSuspectedSpoof?: boolean;
};

/**
 * Returns `true` when USD valuations derived from pool spot/reserve pricing
 * must be suppressed due to a suspected spoof or illiquid pool.
 */
export function shouldSuppressSpoofUsd(
  poolIntegrity?: PoolIntegrityLike | null
): boolean {
  return Boolean(poolIntegrity?.isIlliquidOrSuspectedSpoof);
}

export function formatSpoofSafeCompactUsd(
  value: number | null | undefined,
  poolIntegrity?: PoolIntegrityLike | null
): string {
  if (shouldSuppressSpoofUsd(poolIntegrity)) {
    return SPOOF_SUPPRESSED_USD_LABEL;
  }
  return formatCompactUsd(value);
}

export function formatSpoofSafeSignedUsd(
  value: number | null | undefined,
  poolIntegrity?: PoolIntegrityLike | null
): string {
  if (shouldSuppressSpoofUsd(poolIntegrity)) {
    return SPOOF_SUPPRESSED_USD_LABEL;
  }
  return formatSignedUsd(value);
}

export function formatSpoofSafeUsdPrice(
  value: number | null | undefined,
  poolIntegrity?: PoolIntegrityLike | null
): string {
  if (shouldSuppressSpoofUsd(poolIntegrity)) {
    return SPOOF_SUPPRESSED_USD_LABEL;
  }
  return formatUsdPrice(value);
}
