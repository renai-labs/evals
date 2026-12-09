import { describe, expect, test } from "bun:test"
import { discounted, subtotal, withTax } from "../src/cart"
import { format } from "../src/money"

const items = [
  { name: "pen", price: 1.25, quantity: 4 },
  { name: "notebook", price: 3.5, quantity: 1 },
]

describe("cart", () => {
  test("adds up line items", () => {
    expect(subtotal(items)).toBe(8.5)
  })

  test("takes a percentage off", () => {
    expect(discounted(items, 10)).toBe(7.65)
  })

  test("adds tax", () => {
    expect(withTax(10, 0.08)).toBe(10.8)
  })

  test("rounds tax to the nearest cent", () => {
    expect(withTax(7.65, 0.09)).toBe(8.34)
  })

  test("formats dollars", () => {
    expect(format(8.5)).toBe("$8.50")
  })
})
