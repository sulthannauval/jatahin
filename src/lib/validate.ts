// Runtime checks for server action arguments: they arrive from the client and are not typed at runtime.
import { z } from "zod";
import { addMonths, isDateKey, isMonthKey, monthOf } from "./dates";

/** A database id: a positive safe integer. */
export const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

const id = z.custom<number>(isId, "ID tidak valid.");
const amountText = z.string().max(40);

/** The payday sheet's input. Amounts are still text here (they are parsed like any other nominal). */
export const paydayInputSchema = z
  .object({
    month: z.custom<string>(isMonthKey, "Bulan tidak valid."),
    date: z.custom<string>(isDateKey, "Tanggal tidak valid."),
    salary: z.object({ categoryId: id, amount: amountText }).nullable(),
    bills: z.array(z.object({ billId: id, amount: amountText })).max(200),
    skip: z.array(id).max(200).optional(),
    saving: z.object({ potId: id, amount: amountText, after: z.number().int().nonnegative() }).nullable(),
  })
  // The salary can come a little early or late, so the date may fall in the month before or after.
  .refine((v) => [addMonths(v.month, -1), v.month, addMonths(v.month, 1)].includes(monthOf(v.date)), { message: "Tanggal terlalu jauh dari bulan gajian.", path: ["date"] });

export type PaydayInputParsed = z.infer<typeof paydayInputSchema>;

/** A nominal typed in: a positive whole number of rupiah that is safe to store. Null otherwise. */
export const isAmount = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n > 0;
