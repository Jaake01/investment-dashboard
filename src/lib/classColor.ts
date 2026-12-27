import type { AssetClass } from '../types';

// Defined in index.css, stepped separately for light and dark.
export function classColor(assetClass: AssetClass): string {
  return `var(--class-${assetClass.replace('_', '-')})`;
}
