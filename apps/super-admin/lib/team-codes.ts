import "server-only";
import { randomInt } from "node:crypto";

// Organizing-team codes, e.g. "MRG-7KQ4-X9PD". No 0/O, 1/I/L, so they are easy to read out and
// type. 31^8 combinations: guessing one is not realistic.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function newTeamCode() {
  const chars = Array.from(
    { length: 8 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join("");
  return `MRG-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export type TeamCodeStatus = "active" | "used" | "expired" | "revoked";

export function teamCodeStatus(
  code: {
    uses: number;
    maxUses: number;
    expiresAt: Date | null;
    revokedAt: Date | null;
  },
  now = new Date(),
): TeamCodeStatus {
  if (code.revokedAt) return "revoked";
  if (code.expiresAt && code.expiresAt <= now) return "expired";
  if (code.uses >= code.maxUses) return "used";
  return "active";
}
