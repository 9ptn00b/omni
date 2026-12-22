# Reporting a security issue

Use **Security → Report a vulnerability** on the GitHub repository when private reporting is available. If it is unavailable, open a public issue asking for a private contact channel without including technical details of the vulnerability.

Include the Omni version, Windows version, affected feature and a minimal reproduction using synthetic inputs. Never send real tokens, settings exports, clipboard contents, speech recordings or private server details. If a credential was exposed, revoke it at its provider.

## Trust boundaries

- Extract releases into a folder you control. Keep the executable, DLLs and models from trusted sources. Compare the ZIP’s SHA-256 with the published digest.
- Imported buttons may contain shell commands, links, scripts and elevation requests. Review them before importing or launching them. Button exports are plaintext.
- Clipboard monitoring includes sensitive text copied while Omni is in the tray. Quit Omni to stop capture and clear its in-memory history.
- Use HTTPS and a narrowly scoped Vikunja token. Cloudflare credentials are optional as a pair. Review uncertain sends in Vikunja before retrying.
