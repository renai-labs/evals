import { toCents } from "./money"

export type Item = { name: string; price: number; quantity: number }

export const subtotal = (items: Item[]) => toCents(items.reduce((sum, item) => sum + item.price * item.quantity, 0))

/** Takes `percent` off the subtotal. */
export const discounted = (items: Item[], percent: number) => toCents(subtotal(items) * (1 - percent / 100))

/** Adds tax at `rate` (0.08 is 8%) to an amount. */
export const withTax = (amount: number, rate: number) => toCents(amount * (1 + rate))
