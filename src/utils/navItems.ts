// Spread-friendly helper for building nav item arrays with feature-flag-gated
// entries, e.g. `...withOptionalItem(isRewardScaleEnabled, { label, to })`.
export function withOptionalItem<T>(condition: boolean, item: T): T[] {
  return condition ? [item] : []
}
