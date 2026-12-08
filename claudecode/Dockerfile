ARG BUILD_FROM

# Build a current ttyd web client: the one embedded in the ttyd 1.7.7 binary
# predates OSC 52 clipboard support, so startup serves this build via --index.
# Built with yarn so ttyd's lockfile is honored (npm resolves newer transitive
# deps and fails type-checking). Everything is pinned - ttyd commit, corepack,
# lockfile deps - so the output is reproducible. COREPACK_INTEGRITY_KEYS=0
# keeps the pinned corepack working across npm signing-key rotations;
# integrity comes from the yarn.lock checksums. Drop this stage and the
# --index flag once a ttyd release newer than 1.7.7 ships.
#
# KNOWN FLAKE, CI ONLY: under QEMU aarch64 emulation this stage has died with
# SIGILL (exit 132) on one run and passed on the next with identical input -
# Node's JIT and QEMU's TCG do not get along. It does not affect users: the
# Supervisor builds the add-on natively on their own hardware, with no
# emulation. Re-run the CI job when it happens.
#
# Do NOT "fix" this with FROM --platform=$BUILDPLATFORM. That variable only
# exists under BuildKit; the Supervisor's classic builder leaves it empty and
# the build dies on this very line with "failed to parse platform". Verified
# 2026-11-01.
FROM ${BUILD_FROM} AS ttyd-client
RUN apk add --no-cache curl nodejs npm
ARG TTYD_CLIENT_COMMIT=2922cb89f518bae4d0fcf4d757a7419638fc71fc
RUN curl -fsSL --retry 5 --retry-delay 2 --retry-all-errors \
        "https://github.com/tsl0922/ttyd/archive/${TTYD_CLIENT_COMMIT}.tar.gz" \
        | tar xz && mv "ttyd-${TTYD_CLIENT_COMMIT}" /ttyd
WORKDIR /ttyd/html
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    COREPACK_NPM_REGISTRY=https://registry.npmjs.org \
    COREPACK_INTEGRITY_KEYS=0
RUN npm install -g corepack@0.35.0 && corepack enable && \
    yarn install --immutable && yarn run inline
# Phone and tablet support (touch scrolling, compose bar, copy; see the
# script's header), appended to the inlined client as one more <script>.
COPY rootfs/usr/share/ttyd/mobile.js /ttyd/mobile.js
RUN node -e ' \
      const fs = require("fs"), f = "dist/inline.html"; \
      const html = fs.readFileSync(f, "utf8"); \
      const js = fs.readFileSync("/ttyd/mobile.js", "utf8"); \
      const i = html.lastIndexOf("</body>"); \
      if (i < 0 || /<\/script/i.test(js)) process.exit(1); \
      fs.writeFileSync(f, html.slice(0, i) + "<script>" + js + "</script>" + html.slice(i)); \
    '

FROM ${BUILD_FROM}

# Labels
LABEL maintainer="Robson Felix"
LABEL org.opencontainers.image.title="Claude Code for Home Assistant"
LABEL org.opencontainers.image.description="Claude Code CLI with web terminal and HA integration"
LABEL org.opencontainers.image.source="https://github.com/robsonfelix/robsonfelix-hass-addons"
LABEL org.opencontainers.image.licenses="MIT"

# Environment setup
ENV \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TERM=xterm-256color

# Install system dependencies (ttyd installed separately as static binary)
RUN apk add --no-cache \
    bash \
    curl \
    git \
    github-cli \
    jq \
    nodejs \
    npm \
    openssh-client \
    libstdc++ \
    ncurses \
    vim \
    nano \
    tmux \
    coreutils \
    findutils \
    grep \
    sed \
    gawk \
    ca-certificates \
    openssl \
    ripgrep \
    p7zip \
    poppler-utils \
    socat \
    docker-cli \
    && update-ca-certificates

# Install ttyd static binary (avoids libwebsockets issues); the web client
# it serves comes from the ttyd-client build stage above (see --index).
ARG BUILD_ARCH
RUN case "${BUILD_ARCH}" in \
        amd64) TTYD_ARCH="x86_64" ;; \
        aarch64) TTYD_ARCH="aarch64" ;; \
        armv7|armhf) TTYD_ARCH="armhf" ;; \
        i386) TTYD_ARCH="i686" ;; \
        *) TTYD_ARCH="x86_64" ;; \
    esac && \
    curl -fsSL --retry 5 --retry-delay 2 --retry-all-errors \
        "https://github.com/tsl0922/ttyd/releases/download/1.7.7/ttyd.${TTYD_ARCH}" -o /usr/bin/ttyd && \
    chmod +x /usr/bin/ttyd
COPY --from=ttyd-client /ttyd/html/dist/inline.html /usr/share/ttyd/index.html

# Install Claude Code.
# 2.1.113 replaced the JS entrypoint with a Bun-compiled native binary, whose
# JavaScriptCore requires AVX. Hosts that lack it - notably VMs exposing the
# generic kvm64 CPU model - cannot run 2.1.113+ (it deadlocks or dies with
# SIGILL). Fix that at the hypervisor (Proxmox CPU type "host"), not here.
# No version is hardcoded: take latest when it runs, otherwise the newest
# release that passes a smoke test, so the add-on still builds on such hosts.
# Since config.yaml declares `image:`, users pull this image rather than building
# it, so this smoke test runs on CI hardware - which always has AVX and therefore
# cannot speak for the user's CPU. The startup script re-runs this same script
# when the baked CLI turns out not to run on the host it landed on.
COPY stdin-runner.sh /usr/local/bin/stdin-runner.sh
RUN chmod +x /usr/local/bin/stdin-runner.sh

# The package pulls a ~240MB platform-native binary via optional deps, so clean
# the npm cache and temp dirs in the SAME layer - otherwise ~100MB+ of cache
# gets baked into the image.
COPY install-claude.sh /usr/local/bin/install-claude.sh
# BUILD_VERSION (passed by the Supervisor, and by the builder in CI) is
# referenced inside the RUN so its value is part of this layer's cache key.
# Without it nothing in this layer changes on a version-only bump -- and with
# .dockerignore the build context does not change either -- so the layer cache
# serves the PREVIOUS build's Claude Code and a new release ships a stale CLI.
# Reported by @epicfailing in #54. It matters more now that config.yaml declares
# `image:`: the resolving build happens once in CI, so one stale layer would go
# out to everyone instead of to a single host.
ARG BUILD_VERSION
RUN chmod +x /usr/local/bin/install-claude.sh \
    && echo "addon $BUILD_VERSION" > /etc/claude-code-built-for \
    && /usr/local/bin/install-claude.sh \
    && npm cache clean --force \
    && rm -rf /root/.npm /tmp/*

# Install hass-mcp for Home Assistant integration and pymodbus for Modbus operations
RUN pip3 install --no-cache-dir --break-system-packages hass-mcp pymodbus pyserial

# Install mbpoll (Modbus command line tool) from source
RUN apk add --no-cache --virtual .build-deps \
    build-base \
    cmake \
    libmodbus-dev \
    && git clone https://github.com/epsilonrt/mbpoll.git /tmp/mbpoll \
    && cd /tmp/mbpoll \
    && mkdir build && cd build \
    && cmake .. \
    && make \
    && make install \
    && cd / \
    && rm -rf /tmp/mbpoll \
    && apk del .build-deps \
    && apk add --no-cache libmodbus

# Install @playwright/mcp into /opt to avoid colliding with hass-mcp's
# /usr/local/bin/mcp (both packages would otherwise install a binary named
# `mcp` at the same path). Then symlink the actual playwright-mcp binary
# (different name, no collision) into /usr/local/bin so it lives in PATH and
# in a conventional location — Claude Code's `auto` permission classifier
# treats /opt as unusual.
RUN npm install -g --prefix=/opt/playwright-mcp @playwright/mcp && \
    ln -s /opt/playwright-mcp/bin/playwright-mcp /usr/local/bin/playwright-mcp && \
    npm cache clean --force && \
    rm -rf /root/.npm /tmp/*

# Install Home Assistant CLI (ha command)
# Pinned and retried: a transient DNS failure used to abort the whole build
# (curl exit 6). Upstream publishes only amd64 and aarch64, so other arches skip
# the CLI with a warning instead of failing the build on a 404.
ARG HA_CLI_VERSION=5.2.0
RUN case "${BUILD_ARCH}" in \
        amd64|aarch64) \
            curl -fsSL --retry 5 --retry-delay 2 --retry-all-errors \
                "https://github.com/home-assistant/cli/releases/download/${HA_CLI_VERSION}/ha_${BUILD_ARCH}" \
                -o /usr/local/bin/ha && \
            chmod +x /usr/local/bin/ha ;; \
        *) \
            echo "[WARN] Home Assistant CLI is not published for ${BUILD_ARCH}; the 'ha' command will be unavailable" ;; \
    esac

# Create necessary directories (NOT /root/.claude - will be symlinked at runtime)
RUN mkdir -p \
    /homeassistant \
    /root/.config \
    /root/.local/bin

# Add-on-managed CLAUDE.md (copied to the persistent dir at runtime)
COPY CLAUDE.addon.md /usr/share/claudecode/CLAUDE.addon.md

# Shell and tmux config.
# These were heredocs (RUN cat > file << 'EOF'), which require BuildKit and a
# `# syntax=docker/dockerfile:1.4` directive. Builders without heredoc support
# parsed the body as Dockerfile instructions ("unknown instruction: set").
# COPY works on every builder and needs no syntax image.
COPY rootfs/root/.tmux.conf /root/.tmux.conf
COPY rootfs/root/.bashrc /root/.bashrc
COPY rootfs/usr/local/bin/claude-auto-launch /usr/local/bin/claude-auto-launch
RUN chmod +x /usr/local/bin/claude-auto-launch

# Playwright MCP launcher: resolves the Playwright Browser hostname each time
# the MCP server starts (see the script for why this can't happen at boot).
COPY rootfs/usr/local/bin/playwright-mcp-launch /usr/local/bin/playwright-mcp-launch
RUN chmod +x /usr/local/bin/playwright-mcp-launch

# Helper to pull the OAuth login URL out of the tmux session and save it to a
# file, working around ttyd/xterm.js not supporting OSC 52 clipboard writes
# and its link detector only scanning one wrapped row at a time.
COPY rootfs/usr/local/bin/claude-login-url /usr/local/bin/claude-login-url
RUN chmod +x /usr/local/bin/claude-login-url

# ha-ws: sends commands to Home Assistant's WebSocket API through the Supervisor
# proxy (registry updates, lovelace/config/save, ... that the REST API lacks and
# that must not be done by editing .storage/ while HA runs). Stdlib only.
COPY rootfs/usr/local/bin/ha-ws /usr/local/bin/ha-ws
RUN chmod +x /usr/local/bin/ha-ws

# Ensure .bashrc is sourced for login shells too
RUN echo 'source ~/.bashrc' > /root/.profile

# Set up PATH. The extra_npm_packages install dir is on the persistent HA
# volume so user-installed MCP servers survive add-on rebuilds.
ENV PATH="/root/.local/bin:/homeassistant/.claudecode/npm-global/bin:${PATH}"

# Set working directory
WORKDIR /homeassistant

# Health check.
#
# start-period is 300s, not 10s, because the startup chain can legitimately take
# minutes before ttyd binds: when npm's latest is ahead of the baked CLI the
# update downloads a ~240MB native binary first. With a 10s grace and three 30s
# checks the add-on was marked unhealthy after ~100s and restarted -- and since
# the Supervisor builds a NEW container every start, the install never persisted
# and the next boot began from the baked version again. Measured on a Home
# Assistant Green: installs of 65-71s, a restart about every 84s, six in a row,
# never converging. Reported by @epicfailing in #54.
#
# The ARG BUILD_VERSION above makes this rare rather than merely survivable: a
# fresh release now bakes the current CLI, so the startup update is usually a
# no-op that the registry pre-check skips in seconds.
HEALTHCHECK --interval=30s --timeout=10s --start-period=300s --retries=3 \
    CMD curl -sf http://localhost:7681/ || exit 1

# Startup script that reads config and persists Claude auth
# Use /homeassistant/.claudecode which is always persistent
ENTRYPOINT []
CMD ["/bin/bash", "-c", "\
  export HA_TOKEN=\"$SUPERVISOR_TOKEN\" && \
  export HA_URL=\"http://supervisor/core\" && \
  PERSIST_DIR=/homeassistant/.claudecode && \
  mkdir -p $PERSIST_DIR/config /root/.config && \
  cp /usr/share/claudecode/CLAUDE.addon.md $PERSIST_DIR/CLAUDE.md && \
  touch $PERSIST_DIR/CLAUDE.user.md && \
  if [ ! -L /root/.claude ]; then rm -rf /root/.claude; ln -s $PERSIST_DIR /root/.claude; fi && \
  if [ ! -L /root/.config/claude-code ]; then rm -rf /root/.config/claude-code; ln -s $PERSIST_DIR/config /root/.config/claude-code; fi && \
  if [ ! -L /root/.claude.json ]; then touch $PERSIST_DIR/.claude.json; rm -f /root/.claude.json; ln -s $PERSIST_DIR/.claude.json /root/.claude.json; fi && \
  FONT_SIZE=$(jq -r '.terminal_font_size // 14' /data/options.json) && \
  THEME=$(jq -r '.terminal_theme // \"dark\"' /data/options.json) && \
  SESSION_PERSIST=$(jq -r 'if .session_persistence == null then true else .session_persistence end' /data/options.json) && \
  ENABLE_MCP=$(jq -r 'if .enable_mcp == null then true else .enable_mcp end' /data/options.json) && \
  ENABLE_PLAYWRIGHT=$(jq -r '.enable_playwright_mcp // false' /data/options.json) && \
  PLAYWRIGHT_HOST=$(jq -r '.playwright_cdp_host // \"\"' /data/options.json) && \
  REMOTE_CONTROL=$(jq -r '.enable_remote_control // false' /data/options.json) && \
  RC_SESSION_PREFIX=$(jq -r '.remote_control_session_prefix // \"HomeAssistant\"' /data/options.json) && \
  RC_SERVER=$(jq -r '.remote_control_server // false' /data/options.json) && \
  RC_PERMISSION_MODE=$(jq -r '.remote_control_permission_mode // \"default\"' /data/options.json) && \
  SETTINGS_FILE=/root/.claude/settings.json && \
  [ -f \"$SETTINGS_FILE\" ] || echo '{}' > \"$SETTINGS_FILE\" && \
  if jq -e '.mcpServers.homeassistant.env.HASS_TOKEN' \"$SETTINGS_FILE\" > /dev/null 2>&1; then \
    jq 'del(.mcpServers.homeassistant.env.HASS_TOKEN)' \"$SETTINGS_FILE\" > /tmp/settings.tmp && \
    mv /tmp/settings.tmp \"$SETTINGS_FILE\" && \
    echo '[INFO] Removed a Supervisor token that older versions persisted into settings.json'; \
    echo '[INFO] That file lives in your HA config dir and is included in backups'; \
  fi && \
  ARCH=$(uname -m) && \
  HAS_AVX=true && \
  if echo \"$ARCH\" | grep -qE '^(x86_64|amd64|i[3-6]86)$'; then \
    if ! grep -qw avx /proc/cpuinfo 2>/dev/null; then \
      HAS_AVX=false; \
      echo '[WARN] This CPU does not expose AVX. Claude Code 2.1.113+ is a Bun-compiled'; \
      echo '[WARN] binary that requires it, so this add-on is running an older release.'; \
      echo '[WARN] On Proxmox set the VM CPU type to \"host\" (or x86-64-v3), then fully'; \
      echo '[WARN] stop and start the VM. Verify with: grep -o -m1 avx2 /proc/cpuinfo'; \
    fi; \
  fi && \
  if ! timeout 30 claude --version < /dev/null > /dev/null 2>&1; then \
    echo '[WARN] The Claude Code baked into this image does not run on this host.'; \
    echo '[WARN] The add-on ships prebuilt images, and the build-time smoke test that'; \
    echo '[WARN] picks a version runs on a CI machine, which always has AVX - so it'; \
    echo '[WARN] cannot see your CPU. Searching for the newest release that does run'; \
    echo '[WARN] here; this downloads several candidates and takes a few minutes.'; \
    echo '[WARN] It happens once per add-on update, not on every restart.'; \
    /usr/local/bin/install-claude.sh || echo '[ERROR] No working Claude Code release found'; \
  fi && \
  BUILT_VERSION=$(cat /etc/claude-code-version 2>/dev/null || echo unknown) && \
  INSTALLED_VERSION= && \
  if [ \"$HAS_AVX\" = \"true\" ]; then \
    INSTALLED_VERSION=$(timeout 30 claude --version < /dev/null 2>/dev/null | awk '{print $1}'); \
  fi; \
  [ -n \"$INSTALLED_VERSION\" ] || INSTALLED_VERSION=$BUILT_VERSION; \
  AUTO_UPDATE=$(jq -r '.auto_update_claude // false' /data/options.json) && \
  if [ \"$AUTO_UPDATE\" != \"true\" ]; then \
    echo \"[INFO] Claude Code $INSTALLED_VERSION\"; \
  elif [ \"$HAS_AVX\" = \"false\" ]; then \
    echo '[WARN] auto_update_claude is on, but this CPU lacks AVX; skipping the update'; \
    echo \"[INFO] Claude Code $INSTALLED_VERSION\"; \
  else \
    LATEST=$(timeout 60 npm view @anthropic-ai/claude-code version 2>/dev/null || echo ''); \
    if [ -z \"$LATEST\" ]; then \
      echo \"[WARN] npm registry unreachable; keeping Claude Code $INSTALLED_VERSION\"; \
    elif [ \"$LATEST\" = \"$INSTALLED_VERSION\" ]; then \
      echo \"[INFO] Claude Code $INSTALLED_VERSION (already current)\"; \
    else \
      echo \"[INFO] Updating Claude Code $INSTALLED_VERSION -> $LATEST\"; \
      timeout 300 npm install -g @anthropic-ai/claude-code@$LATEST || echo '[WARN] Update failed; keeping the installed version'; \
      if ! timeout 30 claude --version < /dev/null > /dev/null 2>&1; then \
        echo \"[ERROR] Claude Code $LATEST does not run here; rolling back to $INSTALLED_VERSION\"; \
        timeout 300 npm install -g @anthropic-ai/claude-code@$INSTALLED_VERSION || echo '[ERROR] Rollback failed'; \
      fi; \
    fi; \
  fi && \
  EXTRA_NPM_PREFIX=/homeassistant/.claudecode/npm-global && \
  EXTRA_PKGS=$(jq -r '.extra_npm_packages // [] | join(\" \")' /data/options.json) && \
  if [ -n \"$EXTRA_PKGS\" ]; then \
    mkdir -p \"$EXTRA_NPM_PREFIX\" && \
    echo \"[INFO] Installing extra_npm_packages: $EXTRA_PKGS\" && \
    npm install -g --prefix=\"$EXTRA_NPM_PREFIX\" $EXTRA_PKGS 2>&1 | tail -5 || echo '[WARN] Some extra_npm_packages failed to install'; \
  fi && \
  if timeout 30 claude --version < /dev/null > /dev/null 2>&1; then \
    CLAUDE_OK=true; \
  else \
    CLAUDE_OK=false; \
    echo '[ERROR] claude CLI did not respond within 30s - skipping MCP setup and auto-launch'; \
    echo '[ERROR] The terminal will still start so you can debug from inside the add-on'; \
  fi && \
  if [ \"$CLAUDE_OK\" = \"true\" ]; then \
    timeout 30 claude mcp remove homeassistant -s user > /dev/null 2>&1 || true; \
    timeout 30 claude mcp remove playwright -s user > /dev/null 2>&1 || true; \
  fi && \
  if [ \"$CLAUDE_OK\" = \"true\" ] && [ \"$ENABLE_MCP\" = \"true\" ]; then \
    timeout 30 claude mcp add-json homeassistant '{\"command\":\"hass-mcp\"}' -s user && \
    SETTINGS_FILE=/root/.claude/settings.json && \
    ALLOWED_TOOLS='[\"mcp__homeassistant__get_version\",\"mcp__homeassistant__get_entity\",\"mcp__homeassistant__list_entities\",\"mcp__homeassistant__search_entities_tool\",\"mcp__homeassistant__domain_summary_tool\",\"mcp__homeassistant__list_automations\",\"mcp__homeassistant__get_history\",\"mcp__homeassistant__get_error_log\",\"Read(/homeassistant/**)\",\"Read(/config/**)\",\"Read(/share/**)\",\"Read(/media/**)\",\"Glob(/homeassistant/**)\",\"Glob(/config/**)\",\"Grep(/homeassistant/**)\",\"Grep(/config/**)\"]' && \
    jq --argjson tools \"$ALLOWED_TOOLS\" '.permissions.allow = ($tools + (.permissions.allow // []) | unique)' $SETTINGS_FILE > /tmp/settings.tmp && mv /tmp/settings.tmp $SETTINGS_FILE && \
    echo '[INFO] MCP configured with Home Assistant integration'; \
    echo '[INFO] Pre-authorized read-only MCP tools'; \
  elif [ \"$ENABLE_MCP\" = \"true\" ]; then \
    echo '[WARN] MCP is enabled but was skipped: the claude CLI is not responding'; \
  else \
    echo '[INFO] MCP disabled'; \
  fi && \
  if [ \"$CLAUDE_OK\" = \"true\" ] && [ \"$ENABLE_PLAYWRIGHT\" = \"true\" ]; then \
    PW_MCP_JSON=$(jq -nc --arg host \"$PLAYWRIGHT_HOST\" '{command:\"/usr/local/bin/playwright-mcp-launch\", env:{PLAYWRIGHT_CDP_HOST:$host}}') && \
    timeout 30 claude mcp add-json playwright \"$PW_MCP_JSON\" -s user && \
    if [ -n \"$PLAYWRIGHT_HOST\" ]; then \
      echo \"[INFO] Playwright MCP enabled (host override: $PLAYWRIGHT_HOST)\"; \
    else \
      echo '[INFO] Playwright MCP enabled (hostname auto-detected each time the MCP server starts)'; \
    fi; \
  elif [ \"$ENABLE_PLAYWRIGHT\" = \"true\" ]; then \
    echo '[WARN] Playwright MCP is enabled but was skipped: the claude CLI is not responding'; \
  else \
    echo '[INFO] Playwright MCP disabled'; \
  fi && \
  if [ \"$REMOTE_CONTROL\" = \"true\" ]; then \
    jq '.remoteControlAtStartup = true' \"$SETTINGS_FILE\" > /tmp/settings.tmp && mv /tmp/settings.tmp \"$SETTINGS_FILE\" && \
    echo '[INFO] Remote Control enabled - Claude Code will auto-start with remote control'; \
  else \
    jq 'del(.remoteControlAtStartup)' \"$SETTINGS_FILE\" > /tmp/settings.tmp && mv /tmp/settings.tmp \"$SETTINGS_FILE\"; \
    echo '[INFO] Remote Control auto-start disabled'; \
  fi && \
  if [ \"$THEME\" = \"dark\" ]; then \
    COLORS='{\"background\":\"#1e1e2e\",\"foreground\":\"#cdd6f4\",\"cursor\":\"#f5e0dc\"}'; \
  else \
    COLORS='{\"background\":\"#eff1f5\",\"foreground\":\"#4c4f69\",\"cursor\":\"#dc8a78\"}'; \
  fi && \
  AUTO_LAUNCH=$(jq -r '.auto_launch_claude // \"off\"' /data/options.json) && \
  if [ \"$CLAUDE_OK\" != \"true\" ]; then AUTO_LAUNCH=off; fi && \
  CLAUDE_FLAGS=\"\" && \
  if [ \"$REMOTE_CONTROL\" = \"true\" ]; then CLAUDE_FLAGS=\"--remote-control\"; fi && \
  case \"$AUTO_LAUNCH\" in \
    continue) AUTO_LAUNCH_ARGS=\"--continue $CLAUDE_FLAGS\" ;; \
    new) AUTO_LAUNCH_ARGS=\"$CLAUDE_FLAGS\" ;; \
    *) AUTO_LAUNCH_ARGS=\"\" ;; \
  esac && \
  export CLAUDE_FLAGS AUTO_LAUNCH_ARGS && \
  echo \"[INFO] Auto-launch: $AUTO_LAUNCH\" && \
  if [ \"$SESSION_PERSIST\" = \"true\" ]; then \
    if [ \"$AUTO_LAUNCH\" != \"off\" ]; then \
      SHELL_CMD='tmux new-session -A -s claude /usr/local/bin/claude-auto-launch'; \
    else \
      SHELL_CMD='tmux new-session -A -s claude'; \
    fi; \
  else \
    if [ \"$AUTO_LAUNCH\" != \"off\" ]; then \
      SHELL_CMD='/usr/local/bin/claude-auto-launch'; \
    else \
      SHELL_CMD='bash --login'; \
    fi; \
  fi && \
  if [ \"$REMOTE_CONTROL\" = \"true\" ]; then export CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX=\"$RC_SESSION_PREFIX\"; fi && \
  if [ \"$REMOTE_CONTROL\" = \"true\" ] && [ \"$RC_SERVER\" = \"true\" ] && [ \"$CLAUDE_OK\" = \"true\" ]; then \
    if tmux new-session -d -s rc -c /homeassistant \"while true; do claude remote-control --permission-mode $RC_PERMISSION_MODE; echo '[rc] claude remote-control exited, restarting in 30s'; sleep 30; done\"; then \
      echo \"[INFO] Remote Control server started (permission mode: $RC_PERMISSION_MODE) - view it with: tmux attach -t rc\"; \
    else \
      echo '[WARN] Failed to start the Remote Control server'; \
    fi; \
  elif [ \"$RC_SERVER\" = \"true\" ] && [ \"$REMOTE_CONTROL\" != \"true\" ]; then \
    echo '[WARN] remote_control_server requires enable_remote_control - server not started'; \
  elif [ \"$RC_SERVER\" = \"true\" ]; then \
    echo '[WARN] Remote Control server is enabled but was skipped: the claude CLI is not responding'; \
  fi && \
  { /usr/local/bin/stdin-runner.sh <&0 & } && \
  cd /homeassistant && \
  exec ttyd --port 7681 --writable --ping-interval 30 --max-clients 5 \
    --index /usr/share/ttyd/index.html \
    -t fontSize=$FONT_SIZE \
    -t fontFamily=Monaco,Consolas,monospace \
    -t scrollback=20000 \
    -t \"theme=$COLORS\" \
    $SHELL_CMD \
"]
