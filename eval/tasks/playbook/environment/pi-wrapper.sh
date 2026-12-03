#!/bin/sh
THINKING="${PI_THINKING:-max}"
export PI_CODING_AGENT_DIR="${PI_CODING_AGENT_DIR:-/tmp/pi-config}"
mkdir -p "$PI_CODING_AGENT_DIR"
if [ -f /opt/pi-seed/models.json ]; then
  cp /opt/pi-seed/models.json "$PI_CODING_AGENT_DIR/models.json"
fi
if [ -f /opt/pi-seed/auth.json ]; then
  cp /opt/pi-seed/auth.json "$PI_CODING_AGENT_DIR/auth.json"
fi
exec /root/.bun/bin/pi.real --approve --thinking "$THINKING" "$@"
