# The service.env updater mistakes lines inside multiline quoted values for top-level settings.

opencode: `apps/server/src/cli/service.ts:50` upsertServiceEnv rewrites T3CODE_LAN-like lines inside quoted multiline values

Fixed by the t3code authors in [c54e5b31ce](https://github.com/pingdotgg/t3code/commit/c54e5b31ce) (main).

Changed lines: `const closing = contents.indexOf(quote, offset + line.length);`, `end += contents.slice(offset + line.length, closing).split("\n").length - 1;`, `const span = source.slice(index, end);`, `index = end;`, and `lines.push(span.join("\n"));`. These consume and preserve A's complete quoted multiline assignment, so its inner T3CODE_LAN line is neither rewritten nor marked written, and a real top-level setting is appended.
