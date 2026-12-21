#!/usr/bin/env bash
# Build the V-Pie desktop .deb: a native window (Electron) that runs the V-Pie engine locally.
# The engine runs on Electron's own Node runtime, so nothing else needs installing.
#   ./packaging/build-deb.sh            # amd64
#   ARCH=arm64 ./packaging/build-deb.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ARCH="${ARCH:-amd64}"
case "$ARCH" in amd64) EARCH=x64 ;; arm64) EARCH=arm64 ;; *) echo "unsupported ARCH $ARCH"; exit 1 ;; esac
VERSION="$(node -p "require('./package.json').version")"
ELECTRON="$(node -p "require('./desktop/package.json').devDependencies.electron.replace(/^[^0-9]*/, '')")"
OUT="dist"; STAGE="$OUT/stage/v-pie_${VERSION}_${ARCH}"; CACHE="$OUT/cache"; APP="$STAGE/opt/v-pie"
mkdir -p "$OUT" "$CACHE"; [ -d "$STAGE" ] && find "$STAGE" -mindepth 1 -delete
mkdir -p "$APP"

echo "› building web UI"
npm run build -w web >/dev/null

echo "› bundling engine"
node_modules/.bin/esbuild server/src/index.ts --bundle --platform=node --format=esm --target=node22 \
  --outfile="$APP/server.mjs" --log-level=warning --external:*.node --external:cpu-features \
  --define:process.env.VPIE_BUILD_VERSION="\"$VERSION\"" \
  --banner:js="import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);"
cp -r web/out "$APP/web"
install -Dm644 server/catalog/skills.json.gz "$APP/catalog/skills.json.gz"
install -Dm644 server/catalog/mcp.json.gz "$APP/catalog/mcp.json.gz"

echo "› Electron $ELECTRON (linux-$EARCH)"
LOCAL_DIST=desktop/node_modules/electron/dist
if [ "$EARCH" = x64 ] && [ "$(cat "$LOCAL_DIST/version" 2>/dev/null)" = "$ELECTRON" ]; then
  cp -a "$LOCAL_DIST" "$APP/electron"
else
  ZIP="electron-v$ELECTRON-linux-$EARCH.zip"; REL="https://github.com/electron/electron/releases/download/v$ELECTRON"
  [ -f "$CACHE/$ZIP" ] || curl -fsSL "$REL/$ZIP" -o "$CACHE/$ZIP"
  curl -fsSL "$REL/SHASUMS256.txt" -o "$CACHE/SHASUMS256-electron-$ELECTRON.txt"
  (cd "$CACHE" && grep " \*\?$ZIP\$" "SHASUMS256-electron-$ELECTRON.txt" | sed 's/ \*/  /' | sha256sum -c - >/dev/null) || { echo "checksum mismatch for $ZIP"; exit 1; }
  mkdir -p "$APP/electron" && (cd "$APP/electron" && unzip -q "../../../../../$CACHE/$ZIP")
fi
mv "$APP/electron/electron" "$APP/electron/v-pie"
rm -f "$APP/electron/resources/default_app.asar"
# The app itself: the window shell. It finds the engine at /opt/v-pie/server.mjs.
mkdir -p "$APP/electron/resources/app"
install -m644 desktop/main.cjs desktop/icon.png "$APP/electron/resources/app/"
cat > "$APP/electron/resources/app/package.json" <<PKG
{ "name": "v-pie", "productName": "V-Pie", "version": "$VERSION", "main": "main.cjs", "desktopName": "v-pie.desktop" }
PKG

echo "› desktop integration"
install -Dm755 packaging/v-pie.sh "$STAGE/usr/bin/v-pie"
install -Dm644 packaging/v-pie.desktop "$STAGE/usr/share/applications/v-pie.desktop"
install -Dm644 packaging/v-pie.png "$STAGE/usr/share/icons/hicolor/512x512/apps/v-pie.png"
install -Dm644 packaging/v-pie.svg "$STAGE/usr/share/icons/hicolor/scalable/apps/v-pie.svg"
install -Dm644 packaging/v-pie.service "$STAGE/usr/lib/systemd/user/v-pie.service"

mkdir -p "$STAGE/DEBIAN"
SIZE="$(du -sk "$STAGE" | cut -f1)"
cat > "$STAGE/DEBIAN/control" <<CTRL
Package: v-pie
Version: $VERSION
Section: devel
Priority: optional
Architecture: $ARCH
Installed-Size: $SIZE
Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libgbm1, libasound2 | libasound2t64, libxss1, libxtst6, libatspi2.0-0 | libatspi2.0-0t64, libsecret-1-0, xdg-utils
Recommends: git, openssh-client
Maintainer: V-Pie <hello@v-pie.local>
Description: Agent squads that build together (desktop app)
 V-Pie runs a squad of AI agents that split a task, build it in a shared
 workspace and talk in a social-style feed. Includes a live build graph,
 human-in-the-loop inbox, review, traces, evals, automations, remote
 machines over SSH, a skills library, an MCP connector catalog with
 sign-in, prompt caching, cost modes and budgets.
 Opens in its own window; everything runs on this computer.
CTRL
cat > "$STAGE/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
# Engines left running by the 0.2 launcher ('v-pie' started one in the background with the old bundled
# Node) keep serving the previous UI and break the new window. Stop them; the window starts a fresh one.
pkill -f '^/opt/v-pie/node /opt/v-pie/server.mjs' 2>/dev/null || true
# Chromium's sandbox helper must be setuid root (works even where unprivileged user namespaces are restricted).
if [ -f /opt/v-pie/electron/chrome-sandbox ]; then chown root:root /opt/v-pie/electron/chrome-sandbox; chmod 4755 /opt/v-pie/electron/chrome-sandbox; fi
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q /usr/share/icons/hicolor || true
echo "V-Pie installed. Open it from your app menu or run 'v-pie'."
echo "Headless (servers): 'v-pie serve', or 'systemctl --user enable --now v-pie' to start on login."
POST
chmod 755 "$STAGE/DEBIAN/postinst"

dpkg-deb --build --root-owner-group -Zxz "$STAGE" "$OUT/v-pie_${VERSION}_${ARCH}.deb" >/dev/null
echo "✓ $OUT/v-pie_${VERSION}_${ARCH}.deb ($(du -h "$OUT/v-pie_${VERSION}_${ARCH}.deb" | cut -f1))"
