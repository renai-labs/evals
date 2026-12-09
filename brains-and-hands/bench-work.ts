// The compute benchmark's workload: one thread, integer work only, no I/O, the same code on every place (Bun, and
// the Durable Object's workerd). Counting primes below `limit` by trial division; about 30 s on an M2 Pro core.

export const benchLimit = 44_000_000

export const countPrimes = (limit: number) => {
  let count = 0
  for (let candidate = 2; candidate < limit; candidate++) {
    let prime = true
    for (let divisor = 2; divisor * divisor <= candidate; divisor++) {
      if (candidate % divisor === 0) {
        prime = false
        break
      }
    }
    if (prime) count++
  }
  return count
}
