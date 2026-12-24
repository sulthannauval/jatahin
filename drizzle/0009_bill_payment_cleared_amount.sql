-- The next amount a payment used up, so undoing the payment ("Bukan ini") can put it back.
ALTER TABLE "bill_payments" ADD COLUMN "cleared_amount" bigint;
