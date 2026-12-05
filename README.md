# Quran recitation Telegram bot

A Telegram bot that sends Quran recitation videos (real recitation audio, nature clips, verse text in the caption).
Free-tier only.

- `worker/` Cloudflare Worker: the chat interface (buttons, ranges, reciter choice). Reciter choice is stored in a Durable Object (strongly consistent).
- `render/` + `.github/workflows/render.yml`: GitHub Actions job that builds the video with ffmpeg and sends it to the chat.
- `shared/` code used by both, plus `durations.json` (ayah lengths per reciter, built by the `durations` workflow).
- `clips/` nature clips from Mixkit (Mixkit Free License, https://mixkit.co/license/).

Secrets are never stored in the repo. They live in GitHub Actions secrets and Cloudflare secrets.
