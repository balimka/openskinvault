export type Campaign = { name: string; url: string; affiliate: boolean };
export function campaign(): Campaign | null;
export const giving: {id: string; label: string; url: string}[];
export function resolveLink(id: string): string | null;
