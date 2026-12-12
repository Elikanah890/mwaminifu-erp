export async function resolveShiftId(client: any, userId?: string | null, shopId?: string | null): Promise<string | null> {
  if (!userId || !shopId) return null;
  const shift = await client.shift.findFirst({
    where: { userId, shopId, isActive: true, status: 'OPEN' },
    select: { id: true },
    orderBy: { startedAt: 'desc' },
  });
  return shift?.id ?? null;
}
