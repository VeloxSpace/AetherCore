# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **AetherCore**, **please do NOT open a public GitHub issue**.

Instead, please report it privately so it can be verified and patched before public disclosure:

- **Telegram**: [@Velox95](https://t.me/Velox95)

Please include steps to reproduce, affected files/versions, and any relevant logs (with tokens, private keys, and server IPs redacted).


## Deployment Security

- Keep `/etc/aethercore` and `/var/log/aethercore` private; AetherCore uses a `077` umask and mode `0600` for generated secrets/configuration files.
- Subscription endpoints are HTTPS-only. Self-signed deployments require clients to trust the generated certificate. Do not proxy or downgrade subscription URLs to plain HTTP.
- Pin bootstrap source downloads with `AC_REF` to a reviewed commit SHA for production use. The default `main` ref is convenient but mutable.
- Uninstall (`aether del`) is thorough and unconditional: it removes the Xray/Sing-box/cloudflared binaries, the `~/.acme.sh` install (including its DNS API token and renewal cron), and all AetherCore configuration. Deploying likewise overwrites any pre-existing binaries at those paths. Do not deploy on a host where those components are shared with something you need to keep.
