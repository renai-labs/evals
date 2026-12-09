# The rerun's one image (ARM, for Graviton Fargate): brains, hands and the runner. Built from the evals folder so it
# gets the locked packages. Machines run rerun/machine.ts; the runner runs rerun/wave.ts.
FROM oven/bun:1.4.5-slim

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ripgrep git ca-certificates procps openssl curl unzip \
  && rm -rf /var/lib/apt/lists/*

# The runner starts and stops machines with the AWS CLI.
RUN curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip" -o /tmp/awscli.zip \
  && unzip -q /tmp/awscli.zip -d /tmp && /tmp/aws/install && rm -rf /tmp/aws /tmp/awscli.zip

WORKDIR /opt/bh
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY brains-and-hands/host.ts brains-and-hands/hand.ts brains-and-hands/driver.ts brains-and-hands/timing.ts brains-and-hands/stats.ts brains-and-hands/brain.ts brains-and-hands/hands.ts brains-and-hands/cloud.ts brains-and-hands/tls.ts brains-and-hands/run.ts brains-and-hands/model.ts brains-and-hands/
COPY brains-and-hands/probes brains-and-hands/probes
COPY brains-and-hands/rerun brains-and-hands/rerun
RUN rm -rf brains-and-hands/rerun/infra && mkdir /work && chown bun:bun /work
USER bun
WORKDIR /work
ENV HOME=/home/bun PWD=/work
CMD ["bun", "/opt/bh/brains-and-hands/rerun/machine.ts"]
