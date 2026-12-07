# The ECS hand: the hand program in a container, with the tools the #7 probes use.
FROM oven/bun:1.4.5-slim

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ripgrep git ca-certificates procps \
  && rm -rf /var/lib/apt/lists/*

COPY hand.ts /opt/hand/hand.ts
COPY probes/mcp.ts /opt/hand/probes/mcp.ts
RUN mkdir /work && chown bun:bun /work
WORKDIR /work
USER bun
ENV HAND_HOST=0.0.0.0 PORT=4100 BH_PROBES=/opt/hand/probes
EXPOSE 4100
CMD ["bun", "/opt/hand/hand.ts"]
