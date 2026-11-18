# A service installed for another base directory incorrectly triggers existing-service LAN defaults.

opencode: `apps/server/src/cli/service.ts:98` A service installed for a different T3 home counts as installed, so the new-service T3CODE_LAN=false default is skipped

Fixed by the t3code authors in [33f85846be](https://github.com/pingdotgg/t3code/commit/33f85846be) (main).

if (status.otherBaseDir !== undefined) { return yield* new BootService.BootServiceOtherBaseDirError({ installedBaseDir: status.otherBaseDir, baseDir }); } — This rejects the cross-home installation before it can repoint A's service to B with T3CODE_LAN unset.
