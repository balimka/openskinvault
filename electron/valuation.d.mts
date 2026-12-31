import type { Market } from '../src/model';
import type { SalesSnapshot } from '../src/priceOutliers';
type Flag = { market: Market; price: number; median: number; ratio: number };
export function highQuotes(values: Partial<Record<Market, number>>): Flag[];
export function adjustment(flag: Flag, name: string, snapshot: SalesSnapshot | undefined, now: number): { value: number; volume?: number };
