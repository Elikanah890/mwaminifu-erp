import 'dotenv/config';
import prisma from '../src/config/database';

const apply = process.argv.includes('--apply');

async function main() {
  const rows = await prisma.$queryRaw<Array<{ id: string; lender: string; method: string | null }>>`
    SELECT ct.id, l.lender, ct.method
    FROM "CashTransaction" ct
    JOIN "Loan" l ON l.id = ct.reference
    WHERE ct.type = 'LOAN_DISBURSEMENT'
      AND UPPER(l.lender) LIKE '%CRDB%'
  `;
  console.log(`Found ${rows.length} CRDB loan disbursement(s) to set to bank.`);
  for (const row of rows) console.log(`- ${row.id} ${row.lender} (${row.method ?? 'null'})`);
  if (!apply) {
    console.log('Dry run only. Re-run with --apply after confirming on staging.');
    return;
  }
  for (const row of rows) {
    await prisma.cashTransaction.update({ where: { id: row.id }, data: { method: 'bank' } });
  }
  console.log(`Updated ${rows.length} transaction(s) to method=bank.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
