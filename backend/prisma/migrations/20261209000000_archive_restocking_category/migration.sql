UPDATE "ExpenseCategory"
SET "isArchived" = true
WHERE LOWER("nameEn") = 'restocking'
   OR LOWER("nameSw") = 'ununuzi wa bidhaa';
