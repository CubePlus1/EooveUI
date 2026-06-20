# EooveUI

Local voice assistant UI for an OpenAI-compatible gateway.

## Run

```bash
HOST=0.0.0.0 PORT=5177 GATEWAY_ORIGIN=http://116.62.109.200:8000 node server.js
```

Open:

```text
http://127.0.0.1:5177
```

## Files

- `index.html`, `styles.css`, `app.js`: browser UI and voice interaction logic.
- `server.js`: static server, local conversation persistence, and gateway proxy.
- `https-proxy.js`: optional local HTTPS proxy using certificates in `certs/`.
- `vad.js`, `vad.test.js`: voice activity gate and lightweight tests.

Local logs, certificates, session data, and binaries are intentionally ignored.
