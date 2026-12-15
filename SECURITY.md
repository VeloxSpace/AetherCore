# Security Policy

## Reporting a Vulnerability

Found a bug, have a question, or spotted a security issue in **AetherCore**? You are welcome to open a GitHub issue, or reach out privately on Telegram: [@Velox95](https://t.me/Velox95).

For anything security-sensitive, a private message is preferred so it can be checked and fixed before details are public. Either way, please include steps to reproduce, the affected version, and any relevant logs with tokens, private keys, and server IPs removed.


## Deployment Security

- Keep `/etc/aethercore` and `/var/log/aethercore` private; AetherCore uses a `077` umask and mode `0600` for generated secrets/configuration files.
- Subscription URLs carry a secret token in the path; treat them like passwords and do not share them publicly. With a CA certificate they are served over HTTPS; self-signed deployments fall back to plain HTTP for client compatibility, so prefer a real certificate where possible.
- Pin bootstrap source downloads with `AC_REF` to a reviewed commit SHA for production use. The default `main` ref is convenient but mutable.
- Uninstall (`aether del`) is thorough and unconditional: it removes the Xray/Sing-box/cloudflared binaries, the `~/.acme.sh` install (including its DNS API token and renewal cron), and all AetherCore configuration. Deploying likewise overwrites any pre-existing binaries at those paths. Do not deploy on a host where those components are shared with something you need to keep.
