# apps/server/src/cli/config.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-18. Allow restarts when a stale runtime record matches the server pid.
- 2026-10-04. Reject accidental server launches. Tests: "rejects unknown command words without creating a home or project", "shows help without creating state", "refuses manual startup over a live server before creating directories", "keeps stale records and supervised startup out of the manual launch preflight".

Past bot comments:
- Lines changed later. Medium. Selecting an `OTEL_EXPORTER_OTLP_*_ENDPOINT` at line 259 drops the standard OTLP headers and protocol settings, so authenticated collectors receive no credentials and protobuf-only collectors receive `http/json` payloads instead of the specification's default `http/protobuf`. Reply: an OTEL-configured signal now takes OTEL_EXPORTER_OTLP_{SIGNAL}_HEADERS/PROTOCOL, then the generic ones, with http/protobuf as the default the specification names.
- Lines changed later. Major. Honor standard OTLP export settings for OTEL endpoints. Reply: per-signal headers and protocol win over the generic ones.
