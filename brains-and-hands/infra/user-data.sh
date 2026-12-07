#!/bin/bash
# First boot of the brains-hands box: Docker (also on 127.0.0.1:2375 for the runner's SSM port forward) and Caddy.
# Containers are started by the runner over that forward, not here.
set -euxo pipefail

dnf install -y docker
mkdir -p /etc/systemd/system/docker.service.d
# dockerd on the Unix socket and on loopback TCP only; the security group has no Docker port.
cat > /etc/systemd/system/docker.service.d/tcp.conf <<'EOF'
[Service]
ExecStart=
ExecStart=/usr/bin/dockerd -H fd:// -H tcp://127.0.0.1:2375 --containerd=/run/containerd/containerd.sock
EOF
systemctl daemon-reload
systemctl enable --now docker

docker network create bh || true

mkdir -p /etc/bh /var/lib/caddy
cat > /etc/bh/Caddyfile <<'EOF'
${caddyfile}
EOF

docker run --detach --restart unless-stopped --name caddy --label experiment=brains-hands \
  --network host --cpuset-cpus 0,1 \
  --volume /etc/bh/Caddyfile:/etc/caddy/Caddyfile:ro --volume /var/lib/caddy:/data \
  caddy:2.10-alpine
