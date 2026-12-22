import { PRESENCE_COLORS, colorForSeed } from '@marginalia/shared';

export function getColorForUser(userId: string, seed?: number): string {
  if (seed !== undefined && seed !== null && seed >= 0 && seed < 8) {
    return colorForSeed(seed);
  }
  // Fallback hash of user ID
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash << 5) - hash + userId.charCodeAt(i);
    hash |= 0;
  }
  return colorForSeed(Math.abs(hash) % 8);
}

export { PRESENCE_COLORS };
