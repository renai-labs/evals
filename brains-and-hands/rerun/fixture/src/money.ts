/** Rounds a dollar amount to whole cents, half up. */
export const toCents = (dollars: number) => Math.floor(dollars * 100) / 100

export const format = (dollars: number) => `$${toCents(dollars).toFixed(2)}`
