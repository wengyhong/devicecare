export function toPurchaseDate(purchasedOn: string): Date {
  return new Date(`${purchasedOn}T00:00:00.000Z`);
}
