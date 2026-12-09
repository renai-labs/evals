# The EC2 hand: the hand program in a container, with the tools the #7 probes and W5 use (npx for the filesystem MCP
# server).
FROM oven/bun:1.4.5-slim

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ripgrep git ca-certificates procps nodejs npm \
  && rm -rf /var/lib/apt/lists/*

# W5's stdio MCP server, so `npx -y` finds it at once instead of downloading it inside the session's start.
RUN npm install --global @modelcontextprotocol/server-filesystem@2.4.2

COPY hand.ts /opt/hand/hand.ts
COPY probes/mcp.ts /opt/hand/probes/mcp.ts
RUN mkdir /work && chown bun:bun /work
WORKDIR /work
USER bun
ENV HAND_HOST=0.0.0.0 PORT=4100 BH_PROBES=/opt/hand/probes HOME=/home/bun
EXPOSE 4100
CMD ["bun", "/opt/hand/hand.ts"]
