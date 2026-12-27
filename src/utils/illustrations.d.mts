export const illustrations: readonly string[];
export function pickIllustration(used?: readonly number[]): number;
export function defaultIllustration(id: string): number;
export function postCover(id: string, data: { image?: string; autoCover?: number }): string;
