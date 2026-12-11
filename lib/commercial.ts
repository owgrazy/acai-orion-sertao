export type CommercialTier = { threshold_cents: number; included_extras: number };

export function selectCommercialTier(valueCents: number, tiers: CommercialTier[]) {
  return [...tiers].filter((tier) => tier.threshold_cents <= valueCents).sort((a, b) => b.threshold_cents - a.threshold_cents)[0] ?? null;
}

export function estimateWeightGrams(valueCents: number, pricePerKg: number) {
  if (!Number.isFinite(valueCents) || valueCents <= 0 || !Number.isFinite(pricePerKg) || pricePerKg <= 0) return 0;
  return Math.round((valueCents / 100) / pricePerKg * 1000);
}

export function paidExtrasCount(selectedCount: number, included: number) {
  return Math.max(0, selectedCount - included);
}

export function nextCommercialSuggestion(valueCents: number, tiers: CommercialTier[]) {
  const current = selectCommercialTier(valueCents, tiers);
  const next = [...tiers].filter((tier) => tier.threshold_cents > valueCents && (!current || tier.included_extras > current.included_extras)).sort((a, b) => a.threshold_cents - b.threshold_cents)[0] ?? null;
  if (!next) return null;
  return { additionalCents: next.threshold_cents - valueCents, thresholdCents: next.threshold_cents, includedExtras: next.included_extras };
}
