-- Damaged products created before the decision-price fix carried the original
-- cost, which double-counted the loss when they were later sold.
UPDATE "Product"
SET "costPrice" = "sellingPrice"
WHERE "name" LIKE '%(kasoro)%' AND "costPrice" > "sellingPrice";
