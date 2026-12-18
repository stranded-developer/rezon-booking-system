import { randomInt } from "node:crypto";

/** No 0/O or 1/I/L, so a printed code can't be misread. Same alphabet as the database. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const LENGTH = 6;

/** A spreadsheet opens 23E456 as a number and destroys it, and these codes are exported to one. */
const LOOKS_LIKE_A_NUMBER = /^\d+E\d+$/;

export const safeCode = (code: string) => !LOOKS_LIKE_A_NUMBER.test(code);

/** `count` different random codes. */
export function newCodes(count: number): Set<string> {
  const codes = new Set<string>();
  while (codes.size < count) {
    const code = Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    if (safeCode(code)) codes.add(code);
  }
  return codes;
}
