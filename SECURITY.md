# Security policy

## Reporting a vulnerability

Do not post working exploit details, private data, or malicious uploads in a public issue. Contact the repository maintainer privately using the contact method published in the repository profile.

Include the affected version, impact, and enough information to reproduce the issue safely. Do not access other people's accounts or data while testing.

## Current security boundaries

- Passwords are stored as salted scrypt hashes.
- Session cookies are HTTP-only and SameSite=Lax; production cookies are Secure.
- State-changing API routes require a CSRF token.
- Security headers and a restrictive Content Security Policy are configured.
- Registration, sign-in, uploads, and mutations are rate-limited.
- Uploaded ZIP archives are inspected without extraction; archive entry paths and size limits are checked.
- Public downloads are restricted to published package records.

## Known limitations

The project does not scan files for malware, verify copyright ownership, verify email addresses, send password resets, or automatically establish Bedrock compatibility. Moderation is a human workflow, not a safety guarantee. SQLite and local package storage are intended for a single app instance with a persistent disk. The site operator must maintain backups, monitor server access, keep dependencies updated, and publish applicable privacy and community policies.
