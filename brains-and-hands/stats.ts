// Samples for the rerun (rerun.md 3, "Recorded in every run"), kept in memory and read over HTTP with `?since=<ms>`.
//
//   every process   event-loop lag every 250 ms                    lagSampler()
//   every machine   CPU and memory every 250 ms, from the cgroup    machineSampler()   (rerun/machine.ts)
//
// A sample is [epoch ms, value...]. Rings drop the oldest sample past their limit, so a long run keeps the last hour.

import { readFile } from "node:fs/promises"

export const ring = <T>(limit: number) => {
  const items: T[] = []
  return {
    items,
    push: (item: T) => {
      items.push(item)
      if (items.length > limit) items.splice(0, items.length - limit)
    },
  }
}

/** The `since` query value: samples at or after this epoch ms. */
export const sinceOf = (url: URL) => Number(url.searchParams.get("since") ?? 0)

/** Samples whose first element (epoch ms) is at or after `since`. */
export const after = <T extends readonly number[] | { at: number }>(items: T[], since: number) =>
  // An array also has `at` (Array.prototype.at), so test for the array first.
  items.filter((item) => (Array.isArray(item) ? item[0] : (item as { at: number }).at) >= since)

const periodMs = 250

/** Event-loop lag of this process: how late a 250 ms timer fires. [at, lagMs]. */
export const lagSampler = () => {
  const samples = ring<[number, number]>(14_400)
  let expected = performance.now() + periodMs
  setInterval(() => {
    const now = performance.now()
    samples.push([Date.now(), Math.max(0, Math.round(now - expected))])
    expected = now + periodMs
  }, periodMs).unref?.()
  return samples
}

/** CPU time used, in microseconds, by this cgroup (v2, then v1), or by the whole machine (/proc/stat) without one. */
const cpuMicros = async (): Promise<number> => {
  const v2 = await readFile("/sys/fs/cgroup/cpu.stat", "utf8").catch(() => undefined)
  const usage = v2?.match(/^usage_usec (\d+)/m)?.[1]
  if (usage) return Number(usage)
  const v1 = await readFile("/sys/fs/cgroup/cpuacct/cpuacct.usage", "utf8").catch(() => undefined)
  if (v1) return Number(v1) / 1000
  const [, ...fields] = (await readFile("/proc/stat", "utf8")).split("\n")[0]!.trim().split(/\s+/).map(Number)
  // user nice system idle iowait irq softirq steal: busy = all but idle and iowait, in clock ticks of 10 ms.
  const busy = fields.reduce((sum, value, index) => (index === 3 || index === 4 ? sum : sum + value), 0)
  return busy * 10_000
}

/** Memory in use without the reclaimable file cache, in MiB: as `docker stats` counts it. */
const memoryMiB = async (): Promise<number> => {
  const v2 = await readFile("/sys/fs/cgroup/memory.current", "utf8").catch(() => undefined)
  if (v2) {
    const stat = await readFile("/sys/fs/cgroup/memory.stat", "utf8").catch(() => "")
    const inactive = Number(stat.match(/^inactive_file (\d+)/m)?.[1] ?? 0)
    return (Number(v2) - inactive) / 1048576
  }
  const v1 = await readFile("/sys/fs/cgroup/memory/memory.usage_in_bytes", "utf8").catch(() => undefined)
  if (v1) {
    const stat = await readFile("/sys/fs/cgroup/memory/memory.stat", "utf8").catch(() => "")
    const inactive = Number(stat.match(/^total_inactive_file (\d+)/m)?.[1] ?? 0)
    return (Number(v1) - inactive) / 1048576
  }
  const info = await readFile("/proc/meminfo", "utf8")
  const kib = (name: string) => Number(info.match(new RegExp(`^${name}:\\s+(\\d+)`, "m"))?.[1] ?? 0)
  return (kib("MemTotal") - kib("MemAvailable")) / 1024
}

/**
 * CPU and memory of this machine every 250 ms: [at, cpu % of `vcpu`, memory MiB, memory % of `memoryLimitMiB`].
 * Fargate gives a task a cgroup; an E2B sandbox is its own VM, so /proc covers it.
 */
export const machineSampler = (input: { vcpu: number; memoryLimitMiB: number }) => {
  const samples = ring<[number, number, number, number]>(14_400)
  let last: { at: number; cpu: number } | undefined
  const sample = async () => {
    const [cpu, memory] = await Promise.all([cpuMicros(), memoryMiB()])
    const at = Date.now()
    if (last) {
      const percent = ((cpu - last.cpu) / ((at - last.at) * 1000 * input.vcpu)) * 100
      samples.push([at, Math.round(percent * 10) / 10, Math.round(memory), Math.round((memory / input.memoryLimitMiB) * 1000) / 10])
    }
    last = { at, cpu }
  }
  setInterval(() => void sample().catch(() => {}), periodMs).unref?.()
  return samples
}
