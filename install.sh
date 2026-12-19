#!/bin/bash
set -euo pipefail

PRODUCT_NAME="DeepSeek Harness"
BUNDLE_ID="com.deepseek.dsh"
PROFILE_NAME="desktop"
# Resolve the on-disk spelling of the directory, not the spelling typed by
# the caller. macOS volumes are case-insensitive but DSH compares linked-root
# paths case-sensitively, so a "code" link to a "Code" directory would install
# but its bare imports (for example @deepseek-ai/schemastery) would not
# resolve. /bin/pwd -P returns the canonical case; bash's builtin pwd may keep
# the caller's spelling.
PLUGIN_DIR="$(cd -P "$(dirname "$0")" && /bin/pwd -P)"

YES=0
CHECK=0
NO_RESTART=0
APP_ARG=""
CLI_ARG=""

usage() {
  cat <<'EOF'
Usage: ./install.sh [options]

Install this plugin into the DeepSeek Harness Desktop profile on macOS.
The installer closes DSH, runs the bundled dsh command, and reopens DSH.

Options:
  --yes, -y       Do not ask before closing DSH
  --check         Print the detected paths and exit without changes
  --no-restart    Install while DSH is closed, but do not reopen it
  --app <path>    Use this DeepSeek Harness.app or executable
  --cli <path>    Use this dsh executable instead of the bundled one
  --help, -h      Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --yes|-y)
      YES=1
      shift
      ;;
    --check)
      CHECK=1
      shift
      ;;
    --no-restart)
      NO_RESTART=1
      shift
      ;;
    --app)
      if [ "$#" -lt 2 ]; then
        echo "Error: --app needs a path." >&2
        exit 2
      fi
      APP_ARG="$2"
      shift 2
      ;;
    --app=*)
      APP_ARG="${1#*=}"
      shift
      ;;
    --cli)
      if [ "$#" -lt 2 ]; then
        echo "Error: --cli needs a path." >&2
        exit 2
      fi
      CLI_ARG="$2"
      shift 2
      ;;
    --cli=*)
      CLI_ARG="${1#*=}"
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Error: install.sh is for macOS. Use install.ps1 on Windows." >&2
  exit 1
fi

PACKAGE_JSON="$PLUGIN_DIR/package.json"
if [ ! -f "$PACKAGE_JSON" ]; then
  echo "Error: package.json was not found next to install.sh: $PACKAGE_JSON" >&2
  exit 1
fi
if [ ! -f "$PLUGIN_DIR/cordis.patch.yml" ] || [ ! -f "$PLUGIN_DIR/index.js" ]; then
  echo "Error: this does not look like the plugin checkout: $PLUGIN_DIR" >&2
  exit 1
fi

PLUGIN_NAME="$(sed -n 's/^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*$/\1/p' "$PACKAGE_JSON" | head -n 1)"
if [ -z "$PLUGIN_NAME" ]; then
  echo "Error: the plugin package does not declare a name: $PACKAGE_JSON" >&2
  exit 1
fi
if ! grep -q '"bundle"' "$PACKAGE_JSON"; then
  echo "Error: the plugin package does not declare dsh.bundle: $PACKAGE_JSON" >&2
  exit 1
fi

app_is_running() {
  pgrep -f "Contents/MacOS/DeepSeek Harness" >/dev/null 2>&1
}

normalize_app_bundle() {
  local value="$1"
  value="${value%/}"
  case "$value" in
    */Contents/MacOS/DeepSeek\ Harness)
      value="${value%/Contents/MacOS/DeepSeek Harness}"
      ;;
    */Contents)
      value="${value%/Contents}"
      ;;
  esac
  printf '%s' "$value"
}

app_bundle=""
if [ -n "$APP_ARG" ]; then
  if [ ! -e "$APP_ARG" ]; then
    echo "Error: --app path does not exist: $APP_ARG" >&2
    exit 1
  fi
  app_bundle="$(normalize_app_bundle "$APP_ARG")"
else
  for candidate in "$HOME/Applications/DeepSeek Harness.app" "/Applications/DeepSeek Harness.app"; do
    if [ -d "$candidate" ]; then
      app_bundle="$candidate"
      break
    fi
  done
fi

if [ -z "$app_bundle" ] && app_is_running; then
  app_from_ps="$(ps -ww -ax -o command= 2>/dev/null | \
    sed -n 's#^.*\(/.*DeepSeek Harness\.app\)/Contents/MacOS/DeepSeek Harness.*$#\1#p' | \
    head -n 1 || true)"
  if [ -n "$app_from_ps" ] && [ -d "$app_from_ps" ]; then
    app_bundle="$app_from_ps"
  fi
fi

if [ -z "$app_bundle" ] && command -v mdfind >/dev/null 2>&1; then
  app_from_mdfind="$(mdfind "kMDItemCFBundleIdentifier == '$BUNDLE_ID'" 2>/dev/null | head -n 1 || true)"
  if [ -n "$app_from_mdfind" ] && [ -d "$app_from_mdfind" ]; then
    app_bundle="$app_from_mdfind"
  fi
fi

if [ -z "$app_bundle" ] || [ ! -d "$app_bundle/Contents" ]; then
  echo "Error: could not locate DeepSeek Harness.app. Start DSH once, or pass --app <path>." >&2
  exit 1
fi
app_bundle="${app_bundle%/}"

if [ -n "$CLI_ARG" ]; then
  cli_path="$CLI_ARG"
else
  cli_path="$app_bundle/Contents/Resources/runtime/cli/bin/dsh"
fi
if [ ! -x "$cli_path" ]; then
  echo "Error: the dsh command was not found or is not executable: $cli_path" >&2
  exit 1
fi

detected_profile=""
host_command="$(ps -ww -ax -o command= 2>/dev/null | \
  grep -F 'dsh-desktop-host/lib/index.js' | grep -v grep | head -n 1 || true)"
if [ -n "$host_command" ]; then
  detected_profile="$(printf '%s\n' "$host_command" | tr ' ' '\n' | \
    grep -E '(/|^)profiles/desktop$' | head -n 1 || true)"
fi

if [ -n "$detected_profile" ] && [ -d "$detected_profile" ]; then
  dsh_home="${detected_profile%/profiles/desktop}"
  profile_dir="$detected_profile"
else
  if [ -n "${DSH_HOME:-}" ]; then
    dsh_home="${DSH_HOME%/}"
  else
    dsh_home="$HOME/.dsh"
  fi
  profile_dir="$dsh_home/profiles/$PROFILE_NAME"
fi
profile_package="$profile_dir/package.json"
if [ ! -f "$profile_package" ]; then
  echo "Error: the desktop profile is not initialized ($profile_package). Start DSH once, fully quit it, and run the installer again." >&2
  exit 1
fi

install_spec="link:$PLUGIN_DIR"
running=0
if app_is_running; then
  running=1
fi

echo "Plugin:  $PLUGIN_NAME"
echo "Source:  $PLUGIN_DIR"
echo "DSH:     $app_bundle"
echo "Command: $cli_path"
echo "Profile: $profile_dir"
echo "Install: $install_spec"
echo "Running: $([ "$running" -eq 1 ] && echo yes || echo no)"

if [ "$CHECK" -eq 1 ]; then
  echo "Check completed; nothing was changed."
  exit 0
fi

if [ "$running" -eq 1 ] && { [ -n "${DSH_PROFILE:-}" ] || [ -n "${DSH_PROFILE_DIR:-}" ]; }; then
  echo "Error: this installer is running from inside DSH. Closing DSH would terminate the installer. Run install.command or install.sh from a separate Terminal window." >&2
  exit 1
fi

if [ "$running" -eq 1 ] && [ "$YES" -eq 0 ]; then
  if [ ! -t 0 ]; then
    echo "Error: DSH is running and this shell is not interactive. Re-run with --yes." >&2
    exit 1
  fi
  echo
  echo "DSH is running. The desktop profile must be fully closed while the plugin is installed."
  echo "The installer will close DSH, install the plugin, and reopen DSH."
  read -r -p "Save any running work, then press Enter to continue (or type N to cancel): " answer
  case "$answer" in
    [Nn]|[Nn][Oo])
      echo "Cancelled; nothing was changed."
      exit 0
      ;;
  esac
fi

reopen=0
if [ "$running" -eq 1 ] && [ "$NO_RESTART" -eq 0 ]; then
  reopen=1
fi

cleanup() {
  local status=$?
  trap - EXIT
  if [ "$reopen" -eq 1 ] && ! app_is_running; then
    echo "Reopening DSH..."
    open -b "$BUNDLE_ID" >/dev/null 2>&1 || open "$app_bundle" >/dev/null 2>&1 || true
  fi
  exit "$status"
}
trap cleanup EXIT

if [ "$running" -eq 1 ]; then
  echo "Closing DSH..."
  osascript -e "tell application id \"$BUNDLE_ID\" to quit" >/dev/null 2>&1 || \
    osascript -e "tell application \"$PRODUCT_NAME\" to quit" >/dev/null 2>&1 || true
  tries=0
  while app_is_running && [ "$tries" -lt 30 ]; do
    sleep 0.5
    tries=$((tries + 1))
  done
  if app_is_running; then
    echo "DSH did not exit normally; stopping its remaining processes..."
    pkill -f "Contents/MacOS/DeepSeek Harness" >/dev/null 2>&1 || true
    sleep 1
  fi
  if app_is_running; then
    echo "Error: DSH is still running. Quit it manually and run the installer again." >&2
    exit 1
  fi
fi

export DSH_HOME="$dsh_home"
cd "$PLUGIN_DIR"
if ! "$cli_path" plugin --profile "$PROFILE_NAME" add "$install_spec"; then
  echo "Error: dsh plugin add failed." >&2
  exit 1
fi

if ! grep -q "\"$PLUGIN_NAME\"[[:space:]]*:[[:space:]]*\"link:" "$profile_package"; then
  echo "Error: installation finished, but the profile does not list dependency $PLUGIN_NAME." >&2
  exit 1
fi
bundles_text="$(awk '/"bundles"[[:space:]]*:/ { found=1 } found { print } found && /\]/ { exit }' "$profile_package")"
if ! printf '%s\n' "$bundles_text" | grep -q "\"$PLUGIN_NAME\""; then
  echo "Error: installation finished, but the desktop profile does not select bundle $PLUGIN_NAME." >&2
  exit 1
fi

if [ "$reopen" -eq 1 ]; then
  echo "DSH will be reopened when the installer exits. Open Plugins to confirm the bundle is enabled."
elif [ "$running" -eq 1 ]; then
  echo "DSH is closed. Open it again to load the plugin."
else
  echo "Start DSH to load the plugin."
fi
echo "Installation completed."
