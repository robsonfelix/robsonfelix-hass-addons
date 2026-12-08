# Claude Code for Home Assistant

Run [Claude Code](https://docs.anthropic.com/en/docs/claude-code), Anthropic's AI-powered coding assistant, directly in your Home Assistant sidebar with full access to your configuration.

## Quick Start

```bash
claude "List all my automations"
claude "Turn off all lights in the living room"
claude "Create an automation to turn on lights at sunset"
claude "Why isn't my motion sensor automation working?"
```

## Requirements

- Home Assistant OS or Supervised installation
- [Anthropic account](https://console.anthropic.com/) (authentication handled in terminal)

## Features

- **Web Terminal**: Access Claude Code through a browser-based terminal
- **Config Access**: Read and write Home Assistant configuration files
- **hass-mcp Integration**: Direct control of HA entities and services
- **Session Persistence**: Optional tmux integration to preserve sessions across page refreshes
- **Customizable Theme**: Choose between dark and light terminal themes
- **Phone and Tablet Friendly**: Touch scrolling, a key bar (Esc, Tab, arrows, Ctrl+C), an optional text field with autocorrect, and Copy
- **Multi-Architecture**: Supports amd64, aarch64, armv7, armhf, and i386
- **Secure Authentication**: Claude Code handles its own authentication securely

## Setup

### 1. Install the Add-on

1. Add the repository to Home Assistant
2. Install the "Claude Code" add-on
3. Start the add-on
4. Open the Web UI from the sidebar

### 2. Authenticate with Claude Code

On first launch, Claude Code will prompt you to authenticate:

1. Open the terminal from the HA sidebar
2. Type `claude` to start
3. Follow the authentication prompts
4. Your credentials are stored securely by Claude Code

**Note**: The add-on does NOT require you to enter API keys in the configuration. Claude Code handles authentication itself, storing credentials securely in its own configuration directory. This is more secure than storing keys in Home Assistant's add-on config.

## Using Claude Code

### Basic Usage

Once authenticated, Claude Code is ready to help with:

- Editing Home Assistant YAML configurations
- Creating automations and scripts
- Debugging configuration issues
- Writing custom integrations

### Home Assistant Integration

With hass-mcp enabled, Claude can:

- Query entity states: "What's the temperature in the living room?"
- Control devices: "Turn off all lights in the bedroom"
- List services: "What services are available for climate control?"
- Debug automations: "Why didn't my morning routine trigger?"

`ha-ws` (in the terminal) sends commands to Home Assistant's WebSocket API, for the
changes the REST API cannot make and that must not be made by editing `.storage/`
while HA runs (HA rewrites those files from memory on shutdown): entity, device and
area registry updates, `lovelace/config/save`, `energy/save_prefs`, recorder
statistics. One command, a JSON file of commands, or `-` for stdin; one JSON reply per
line; `--keep-going` carries on after a failed command. For example:
`ha-ws '{"type": "config/entity_registry/update", "entity_id": "light.a", "new_entity_id": "light.b"}'`.

### Example Commands

```bash
# Start interactive session
claude

# One-off commands
claude "Add a new automation that turns on the porch light at sunset"
claude "Check my configuration.yaml for errors"
claude "List all unavailable entities"

# Continue previous conversation
claude --continue
```

### Keyboard Shortcuts

| Shortcut | Command |
|----------|---------|
| `c` | `claude` |
| `cc` | `claude --continue` |
| `ha-config` | Navigate to config directory |
| `ha-logs` | View Home Assistant logs |

## Headless Runs from Automations

Any Home Assistant automation can start a headless Claude Code session and
pass the entire task as data, using the built-in `hassio.addon_stdin`
service:

```yaml
- action: hassio.addon_stdin
  data:
    addon: XXXXXXXX_claudecode   # your installed slug
    input:
      run_id: morning-report
      prompt: >-
        Read the temperatures of all climate entities and send a summary
        to notify.mobile_app_phone.
      model: sonnet
      allowed_tools:
        - mcp__homeassistant__*
        - Bash
```

- One of `prompt` (inline text) or `prompt_file` (a path visible inside the
  add-on, e.g. `/share/task.md`) is required; everything else is optional.
- `model` and `allowed_tools` fall back to the `default_task_model` /
  `default_task_allowed_tools` add-on options. Headless runs cannot answer
  permission prompts, so the allow-list defines what the agent may do.
- Runs are serialized (one at a time) and killed after
  `task_max_runtime_minutes`.
- The add-on fires Home Assistant events your automations can react to:
  `claudecode_run_started` (`run_id`, `log_path`) and
  `claudecode_run_finished` (`run_id`, `success`, `exit_code`,
  `duration_seconds`, `log_path`, `output_tail`).
- Transcripts are written to the add-on config directory
  (`task-logs/<run_id>-<timestamp>.log`).
- Authentication reuses the login you completed in the web terminal.
- Send `{"abort": true}` on the same channel to hard-kill the active
  run (finish event carries `aborted: true`); a task sent while another
  is running is rejected with a `claudecode_run_rejected` event.

### Give it a friendlier name

`hassio.addon_stdin` is generic plumbing. Wrap it once in a script with
typed fields and every automation gets a readable, first-class action:

```yaml
script:
  claude_agent:
    alias: Claude agent
    fields:
      prompt: {selector: {text: {multiline: true}}}
      run_id: {default: task, selector: {text: {}}}
      model: {selector: {text: {}}}
    sequence:
      - action: hassio.addon_stdin
        data:
          addon: XXXXXXXX_claudecode
          input:
            run_id: "{{ run_id | default('task') }}"
            prompt: "{{ prompt | default('') }}"
            model: "{{ model | default('') }}"
```

Then: `action: script.claude_agent` with `prompt:` / `run_id:` data.

## Configuration Options

| Option | Description | Default |
|--------|-------------|---------|
| `enable_mcp` | Enable HA integration | true |
| `enable_playwright_mcp` | Enable browser automation via the Playwright Browser add-on | false |
| `playwright_cdp_host` | Override the Playwright Browser hostname (auto-detected when empty) | "" |

> **Playwright version coupling.** `@playwright/mcp` is installed unpinned, so
> every rebuild of this add-on picks up the newest client, while the browser it
> drives comes from the Playwright Browser add-on and only moves when that
> add-on's base image is bumped. The two drift apart on their own. CDP tolerates
> a modest gap, but if browser automation starts failing with protocol errors,
> compare the two versions before looking anywhere else.
| `terminal_font_size` | Font size (10-24) | 14 |
| `terminal_theme` | dark or light | dark |
| `working_directory` | Start directory | /homeassistant |
| `session_persistence` | Use tmux for persistent sessions | true |
| `auto_update_claude` | Auto-update Claude Code on startup (rolls back automatically if the new release cannot run) | true |
| `auto_launch_claude` | Start Claude Code automatically when the terminal opens: `off` (plain shell), `new` (fresh session), or `continue` (resume the last session). Exiting Claude drops you into a shell | off |
| `enable_remote_control` | View and steer the session from claude.ai/code or the Claude mobile app. See the security note below | false |
| `remote_control_session_prefix` | Prefix for auto-generated Remote Control session names | HomeAssistant |
| `extra_npm_packages` | List of npm package specs to install at every container start under `/homeassistant/.claudecode/npm-global` (persistent across add-on rebuilds). Bin dir is on `PATH`. Use to add custom MCP servers without forking the Dockerfile. | `[]` |
| `remote_control_server` | Run a Remote Control server at boot so you can start new sessions from claude.ai/code or the Claude mobile app. Requires `enable_remote_control` | false |
| `remote_control_permission_mode` | Permission mode for sessions started through the server: `default`, `acceptEdits`, `auto`, `plan` or `dontAsk` | default |

### Remote Control

With `enable_remote_control`, sessions can be driven from `claude.ai/code` or the Claude mobile app (requires a Pro, Max, Team, or Enterprise subscription; API keys are not supported).

`enable_remote_control` on its own applies to sessions you start in the web terminal, so nothing is reachable until you open it and run `claude`. Turn on `remote_control_server` as well to run `claude remote-control` in the background as soon as the add-on boots. It shows up in claude.ai/code and the mobile app, where you can start new sessions that run in `/homeassistant`. It runs in its own tmux session (`tmux attach -t rc` to view it) and restarts automatically if it exits. `remote_control_permission_mode` sets the permission mode for those sessions. The machine appears under your Home Assistant host's name (for example `homeassistant`), not the add-on's container name, because the add-on shares the host's hostname (`host_uts`).

**Security note:** this add-on runs as root with full access to your Home Assistant host. Anyone who can sign in to the linked Claude account can control it, and with `remote_control_server` on they can start new sessions on it at any time. Leave this off unless you need it.

### Custom MCP servers (`extra_npm_packages`)

Add-on updates rebuild the container and wipe anything you `npm install -g` manually. `extra_npm_packages` re-installs a list of packages on every container start, to a persistent path on the HA volume.

**Install:**

1. Add packages to the option in the add-on Configuration tab:
   ```yaml
   extra_npm_packages:
     - "@modelcontextprotocol/server-filesystem"
     - "some-other-mcp@1.4.2"
     - "@vendor/mcp"
   ```
2. Restart the add-on. Watch the log for `[INFO] Installing extra_npm_packages: ...`.
3. Open a terminal in Claude Code and register the MCP server:
   ```bash
   claude mcp add-json filesystem '{"command":"mcp-server-filesystem","args":["/homeassistant"]}' -s user
   ```
   The binary lives at `/homeassistant/.claudecode/npm-global/bin/<bin-name>` and that directory is on `PATH`, so referencing it by name works.

The MCP registration itself is persistent (stored in `~/.claude/settings.json`, which is symlinked to the HA volume), so step 3 is one-time.

**Caveats:**
- Re-installs on every container start; unpinned packages get the latest each time.
- A bad package name logs `[WARN]` but doesn't stop the add-on.
- Don't know the binary name? Run `ls /homeassistant/.claudecode/npm-global/bin/` after install.

## File Locations

| Path | Description | Access |
|------|-------------|--------|
| `/homeassistant` | HA configuration directory | read-write |
| `/share` | Shared folder | read-write |
| `/media` | Media folder | read-write |
| `/ssl` | SSL certificates | read-only |
| `/backup` | Backups | read-only |

## Customizing Claude's Instructions

The add-on regenerates `~/.claude/CLAUDE.md` (Claude Code's persistent instructions file) on every start, so don't edit it directly. Put your own instructions in `/homeassistant/.claudecode/CLAUDE.user.md` instead: the add-on creates it empty, never modifies it, and `CLAUDE.md` imports it — so anything you write there loads into every Claude Code session and survives restarts and add-on updates.

## Session Persistence

When `session_persistence` is enabled, the add-on uses tmux to maintain your terminal session. This means:

- Your session survives browser refreshes
- You can disconnect and reconnect without losing context
- Claude Code conversations are preserved

### tmux Commands

If you're new to tmux:

| Key | Action |
|-----|--------|
| `Ctrl+b d` | Detach from session (keeps it running) |
| `Ctrl+b [` | Enter scroll/copy mode (use arrow keys) |
| Mouse wheel | Scroll up/down (auto-enters copy mode) |
| One-finger swipe (phone/tablet) | Scroll up/down (auto-enters copy mode), with momentum after a flick |
| `q` | Exit scroll/copy mode |

### Customizing tmux

Anything you put in `/homeassistant/.claudecode/tmux.conf` is loaded last and overrides the defaults. That file lives in your config directory, so it survives restarts, rebuilds and reinstalls:

```bash
echo 'set -g mouse off' > /homeassistant/.claudecode/tmux.conf
```

Turning the mouse off restores native browser selection and copy/paste while keeping persistent sessions. Alternatively set `session_persistence: false` to drop tmux entirely.

### Copy and Paste in tmux

Since tmux captures mouse events, copy/paste works differently:

| Action | How to do it |
|--------|--------------|
| **Copy (tmux copy-mode)** | Scroll up (enters copy-mode), select, then copy — lands directly on your clipboard¹ |
| **Copy** | Hold `Ctrl+Shift` while selecting text with mouse |
| **Paste** | `Shift+Insert` or middle-click |
| **Alternative paste** | `Ctrl+Shift+V` (browser dependent) |

¹ OSC 52 needs **HTTPS or localhost** — on plain HTTP, use the modifier-key gesture instead. Bonus: copy-mode copies wrapped lines as one logical line, so long URLs come out intact.

**Note**: Regular right-click paste and simple mouse selection won't work because tmux intercepts these events for scrolling.

#### Authenticating Claude Code (first launch)

**Click the URL** — this works everywhere, including plain HTTP. It's a real hyperlink (OSC 8): even though it wraps, any row opens the complete URL in a new tab after a confirmation prompt.

Over **HTTPS** (or localhost), the CLI's **press `c` to copy** hint also works via OSC 52. On plain HTTP browsers block clipboard writes — use the click.

Don't drag-select the URL: its rows are separate lines and copy with line breaks. If you need it as text, **zoom out** (`Ctrl + -` / `Cmd + -`) until it fits on one line.

Then authenticate in the browser, copy the auth code, and paste it back with `Shift+Insert` or `Ctrl+Shift+V`.

If you would rather have the URL as plain text — to open it on another machine, or if your browser blocks the click — run `claude-login-url` in a second tmux window (`Ctrl+b c`). It reassembles the full URL from the scrollback even when wrapped and writes it to `/homeassistant/claude-login-url.txt` (mode 600). Delete that file when you are done: it lives in your config directory, which is included in HA backups. The helper needs `session_persistence: true`; without tmux, native browser copy works directly.

### On a Phone or Tablet

In the Home Assistant iOS/Android app (or any touch-only browser):

| Action | How to do it |
|--------|--------------|
| **Scroll** | Swipe with one finger; flick for momentum, tap to stop |
| **Type** | Tap the terminal and type, as on a desktop |
| **Esc, Tab, Shift+Tab, arrows, Ctrl+C, Enter** | The key bar under the terminal |
| **Autocorrect, dictation, paste** | `⌨` opens a text field where they work; `Send` types the text into the terminal and presses Enter |
| **Copy** | `Copy` shows the text on screen in a panel: select it, or `Copy all`. Scroll to what you want first |

The key bar only appears on touch-only devices. `⌨` is remembered per device: while the text field is open, a tap on the terminal opens or closes its keyboard.

### Scrolling and Session Persistence Trade-offs

**With tmux (`session_persistence: true`):**
- ✅ Session survives browser refresh/disconnect
- ✅ Can detach and reattach to running sessions
- ✅ Long-running Claude tasks continue in background
- ✅ Mouse wheel scrolling works (enters copy mode automatically)
- ✅ Touch scrolling on phones and tablets (one-finger swipe, e.g. in the Home Assistant iOS/Android app)
- ✅ 20,000 line scrollback buffer
- ✅ Copy-mode copies and `claude`'s "press `c` to copy" go straight to your clipboard (HTTPS/localhost only)
- ✅ OSC 8 hyperlinks (e.g. the `/login` URL) open complete with one click
- ⚠️ Use middle-click or Shift+Insert to paste (right-click paste may not work)

**Without tmux (`session_persistence: false`):**
- ✅ Native browser scrolling
- ✅ Simpler terminal behavior
- ✅ Standard copy/paste behavior
- ❌ Session lost on browser refresh
- ❌ Session lost if add-on restarts

**Recommendation:**
- Use `session_persistence: true` (default) if you run long tasks or need to survive disconnects
- Use `session_persistence: false` if you need standard copy/paste behavior

## Security

### Authentication
- **No API keys in add-on config**: Claude Code handles authentication itself
- Credentials are stored securely in Claude Code's own directory (`~/.claude/`)
- This is more secure than storing keys in Home Assistant's configuration

### Container Security
- The Supervisor token is passed in via the environment and is not written to disk. Versions before 1.2.65 persisted it into `settings.json` inside your config directory, which is included in Home Assistant backups; 1.2.65 scrubs it on startup
- Claude Code's credentials live in `/homeassistant/.claudecode/`, part of your config directory and therefore included in backups. Treat HA backups as secrets
- File access is limited to mapped directories
- The add-on runs as root with `full_access`, Docker socket access, and the Supervisor API. Anything that can drive Claude Code here can control your Home Assistant host

## Troubleshooting

### Authentication issues

Claude Code manages its own authentication. If you have issues:
1. Type `claude` to start the authentication flow
2. Follow the prompts to log in or enter your API key
3. Credentials are saved automatically for future sessions

**Can't copy the URL or paste the auth code?** The terminal uses tmux, which changes how copy/paste works, and the CLI's own "press `c` to copy" hint doesn't work in this browser terminal (see [Authenticating Claude Code](#authenticating-claude-code-first-launch) for the `claude-login-url` workaround). See [Copy and Paste in tmux](#copy-and-paste-in-tmux) for general copy/paste instructions.

### hass-mcp not working

1. Verify `enable_mcp` is true in configuration
2. Check add-on logs for connection errors
3. Restart the add-on after configuration changes

### Add-on won't start, or the log stops after "Checking for Claude Code updates"

Your CPU probably doesn't expose **AVX**. Since 2.1.113, Claude Code is a Bun-compiled native binary whose JavaScript engine requires it, and every `claude` command — even `claude --version` — hangs without it. That blocks startup before the terminal server binds its port, so Home Assistant reports the add-on as unhealthy.

This is common on virtual machines using a generic CPU model. Check from any terminal on the host:

```bash
grep -o -m1 avx2 /proc/cpuinfo   # no output means AVX2 is missing
```

Fix it at the hypervisor, not in the add-on:

- **Proxmox**: VM → Hardware → Processor → Type: `host` (or `x86-64-v3`)
- **libvirt / virt-manager**: CPU model → *Copy host CPU configuration*
- **ESXi / UnRAID**: enable host CPU passthrough

Then fully **stop and start** the VM — a reboot alone doesn't re-negotiate the CPU model.

Until you do, the add-on still works: the build automatically falls back to Claude Code 2.1.112, the last release that runs without AVX, and startup prints a warning explaining this.

### A simple question burned a whole usage block

The add-on does not change how Claude Code consumes tokens — it ships the stock
CLI. But it pre-authorizes `Read`, `Glob` and `Grep` over `/homeassistant/**`,
and Home Assistant's own log is frequently tens of thousands of lines. A single
`Read` of `home-assistant.log` can consume an enormous amount of context, which
is usually what is behind "I asked something trivial and ran out of credits".

What helps:

- Ask for targeted reads. `grep` for a pattern with a line limit beats reading a
  log whole: *"grep the last 50 lines mentioning zwave in home-assistant.log"*.
- Keep the log out of the question when it is not relevant. Claude reaches for
  it readily because it is pre-authorized.
- Watch the model. The CLI's default changed to Opus in late 2026, which costs
  noticeably more on equivalent work; `/model` switches it per session.
- For recurring tasks, consider the headless runs described above with a narrow
  `allowed_tools` list, rather than an interactive session with full file access.

### Terminal not loading

1. Check that the add-on is running (green indicator)
2. Try refreshing the page
3. Check browser console for errors
4. Review add-on logs for ttyd errors

### Session not persisting

1. Ensure `session_persistence` is set to true
2. The session is named "claude" - it will auto-attach on reconnect

### Configuration changes not applying

After changing configuration:
1. Save the configuration
2. Restart the add-on completely

## Support

- [GitHub Issues](https://github.com/robsonfelix/robsonfelix-hass-addons/issues)
- [Home Assistant Community](https://community.home-assistant.io/)
