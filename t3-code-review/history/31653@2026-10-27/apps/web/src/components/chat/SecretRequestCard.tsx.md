# apps/web/src/components/chat/SecretRequestCard.tsx

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past bot comments:
- Lines not changed. High. `type="text"` leaves the secret visible in browsers that do not implement `-webkit-text-security`, so anyone viewing the screen can read the value while it is entered. Reply: Intentional.
