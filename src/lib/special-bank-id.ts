export const SPECIAL_BANK_ID_PREFIX = "special-bank-";

/** Otázka vložená zo špeciálnej banky. Bežná banka ju nepočíta ako použitú ani ako duplicitu. */
export function isSpecialBankId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(SPECIAL_BANK_ID_PREFIX);
}
