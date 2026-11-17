// The repository under review: a local mirror, one installed copy per case, and fast working copies of it.

import { $ } from "bun"
import { mkdir, rm, symlink } from "node:fs/promises"
import path from "node:path"
import { repo, root, type ReviewCase } from "./cases.js"

/** A full bare clone of the repository. Only these scripts read it; reviewers get a working copy cut at the snapshot. */
export const mirror = async (...commits: string[]) => {
  const git = `${root}/.cache/${repo.split("/")[1]}.git`
  if (!(await Bun.file(`${git}/HEAD`).exists())) await $`git clone --bare --quiet https://github.com/${repo}.git ${git}`
  for (const commit of commits)
    if ((await $`git -C ${git} cat-file -e ${commit}^{commit}`.nothrow().quiet()).exitCode !== 0) await $`git -C ${git} fetch --quiet origin ${commit}`
  return git
}

/**
 * One installed copy per case. It holds only the history the snapshot and its base reach, and no remote, so the
 * commits that fixed the bugs are not in it. Branch `pr-<number>` is the snapshot; `main` is the base.
 */
const installs = new Map<number, Promise<string>>()
export const install = (c: ReviewCase) => {
  if (!installs.has(c.pr))
    installs.set(
      c.pr,
      (async () => {
        const folder = `${root}/.cache/checkouts/${c.pr}`
        if (await Bun.file(`${folder}.ready`).exists()) return folder
        const git = await mirror(c.snapshot, c.base)
        await rm(folder, { recursive: true, force: true })
        await mkdir(folder, { recursive: true })
        await $`git -C ${git} update-ref refs/evals/${c.pr}/snapshot ${c.snapshot}`
        await $`git -C ${git} update-ref refs/evals/${c.pr}/base ${c.base}`
        await $`git -C ${folder} init --quiet --initial-branch=pr-${c.pr}`
        await $`git -C ${folder} fetch --quiet --no-tags --update-head-ok ${git} refs/evals/${c.pr}/snapshot:refs/heads/pr-${c.pr} refs/evals/${c.pr}/base:refs/heads/main`
        await $`git -C ${folder} reset --quiet --hard`
        // The repository pins pnpm and node versions; use its pnpm, skip its node check, and run no install scripts.
        const installed = await $`npx -y pnpm@12.14.0 install --frozen-lockfile --ignore-scripts --config.engine-strict=false`
          .cwd(folder)
          .env({ ...process.env, npm_config_manage_package_manager_versions: "false" })
          .nothrow()
          .quiet()
        if (installed.exitCode !== 0) console.warn(`#${c.pr}: install failed, reviewers get no node_modules\n${installed.stderr.toString().slice(-500)}`)
        await Bun.write(`${folder}.ready`, installed.exitCode === 0 ? "installed\n" : "no node_modules\n")
        return folder
      })(),
    )
  return installs.get(c.pr)!
}

/** git locks a repository while it adds or removes a worktree, so worktree commands on one install run one at a time. */
const queues = new Map<string, Promise<unknown>>()
const oneAtATime = <T>(folder: string, task: () => Promise<T>): Promise<T> => {
  const next = (queues.get(folder) ?? Promise.resolve()).then(task, task)
  queues.set(folder, next.catch(() => undefined))
  return next
}

/** The node_modules folders of an install, relative to it. */
const moduleFolders = new Map<string, Promise<string[]>>()
const moduleFoldersOf = (folder: string) => {
  if (!moduleFolders.has(folder))
    moduleFolders.set(folder, $`find . -name node_modules -type d -prune`.cwd(folder).text().then((out) => out.split("\n").filter(Boolean)))
  return moduleFolders.get(folder)!
}

/**
 * A working copy for one review or judgment: a git worktree of the install at `commit` (the snapshot unless given),
 * with each node_modules folder linked to the installed one. It takes seconds to make and to remove; a full copy of
 * the 243,000 files took minutes and loaded the machine. Its history is the install's, with no remote.
 *
 * A later commit, to judge a bot comment at the commit it was posted on, gets its own repository without
 * node_modules. A later commit must never enter the install, because every reviewer worktree shares its objects.
 */
export const checkout = async (c: ReviewCase, work: string, commit = c.snapshot) => {
  const folder = await install(c)
  await removeCheckout(c, work)
  await mkdir(path.dirname(work), { recursive: true })
  if (commit !== c.snapshot) {
    const git = await mirror(commit)
    await $`git -C ${git} update-ref refs/evals/${c.pr}/at/${commit} ${commit}`
    await $`git init --quiet --initial-branch=pr-${c.pr} ${work}`
    await $`git -C ${work} fetch --quiet --no-tags --update-head-ok ${git} refs/evals/${c.pr}/at/${commit}:refs/heads/pr-${c.pr} refs/evals/${c.pr}/base:refs/heads/main`
    await $`git -C ${work} reset --quiet --hard`
    return work
  }
  await oneAtATime(folder, () => $`git -C ${folder} worktree add --quiet --detach ${work} ${commit}`.quiet())
  for (const relative of await moduleFoldersOf(folder)) {
    await mkdir(path.dirname(path.join(work, relative)), { recursive: true })
    await rm(path.join(work, relative), { recursive: true, force: true })
    await symlink(path.join(folder, relative), path.join(work, relative))
  }
  return work
}

/** Removes a working copy. Its node_modules are links, so the installed packages stay. */
export const removeCheckout = async (c: ReviewCase, work: string) => {
  const folder = await install(c)
  await oneAtATime(folder, () => $`git -C ${folder} worktree remove --force ${work}`.nothrow().quiet())
  await rm(work, { recursive: true, force: true })
  await oneAtATime(folder, () => $`git -C ${folder} worktree prune`.nothrow().quiet())
}

/** Runs `task` in a fresh working copy and removes the copy afterwards. */
export const withCheckout = async <T>(c: ReviewCase, work: string, task: (work: string) => Promise<T>, commit?: string) => {
  await checkout(c, work, commit)
  return task(work).finally(() => removeCheckout(c, work))
}
