import { z } from "zod";

// Inputs stay compatible with the form; canonical calculations use BigInt.
export const idrAmountSchema = z.preprocess(
  (value) => typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value,
  z.number()
    .int("Nominal harus berupa Rupiah bulat, tanpa pecahan")
    .min(0, "Nominal tidak boleh negatif")
    .max(Number.MAX_SAFE_INTEGER, "Nominal melebihi batas integer aman")
);
