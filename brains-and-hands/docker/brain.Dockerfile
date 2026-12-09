# The EC2 brain: the brain host (host.ts) in a container. Built from the evals folder so it gets the locked packages.
# The same image runs the scripted model (model.ts) and the session-log copier (copier.ts) on the box.
FROM oven/bun:1.4.5-slim

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ripgrep git ca-certificates procps \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/bh
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY brains-and-hands/host.ts brains-and-hands/driver.ts brains-and-hands/timing.ts brains-and-hands/model.ts brains-and-hands/copier.ts brains-and-hands/
COPY brains-and-hands/probes brains-and-hands/probes
RUN mkdir /work && chown bun:bun /work
USER bun
WORKDIR /work
ENV HOME=/home/bun PWD=/work
EXPOSE 4200
CMD ["bun", "/opt/bh/brains-and-hands/host.ts"]
