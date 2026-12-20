#!/usr/bin/env bash
# Build a .deb that bundles its own Node runtime, so it runs on stock Debian/Ubuntu.
#   ./packaging/build-deb.sh            # amd64
#   ARCH=arm64 ./packaging/build-deb.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ARCH="${ARCH:-amd64}"
case "$ARCH" in amd64) NARCH=x64 ;; arm64) NARCH=arm64 ;; *) echo "unsupported ARCH $ARCH"; exit 1 ;; esac
VERSION="$(node -p "require('./package.json').version || '0.1.0'")"
NODE_LINE="${NODE_LINE:-latest-v22.x}"
OUT="dist"; STAGE="$OUT/stage/v-pie_${VERSION}_${ARCH}"; CACHE="$OUT/cache"
mkdir -p "$OUT" "$CACHE"; [ -d "$STAGE" ] && find "$STAGE" -mindepth 1 -delete
mkdir -p "$STAGE"

echo "› building web UI"
npm run build -w web >/dev/null

echo "› bundling server"
mkdir -p "$STAGE/opt/v-pie"
node_modules/.bin/esbuild server/src/index.ts --bundle --platform=node --format=esm --target=node22 \
  --outfile="$STAGE/opt/v-pie/server.mjs" --log-level=warning --external:*.node --external:cpu-features \
  --banner:js="import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);"
cp -r web/out "$STAGE/opt/v-pie/web"
install -Dm644 server/catalog/skills.json.gz "$STAGE/opt/v-pie/catalog/skills.json.gz"
install -Dm644 server/catalog/mcp.json.gz "$STAGE/opt/v-pie/catalog/mcp.json.gz"

echo "› fetching Node runtime ($NODE_LINE, linux-$NARCH)"
SUMS="$CACHE/SHASUMS256-$NODE_LINE.txt"
curl -fsSL "https://nodejs.org/dist/$NODE_LINE/SHASUMS256.txt" -o "$SUMS"
TARBALL="$(grep -o "node-v[0-9.]*-linux-$NARCH.tar.xz" "$SUMS" | head -1)"
[ -f "$CACHE/$TARBALL" ] || curl -fsSL "https://nodejs.org/dist/$NODE_LINE/$TARBALL" -o "$CACHE/$TARBALL"
(cd "$CACHE" && grep " $TARBALL\$" "$(basename "$SUMS")" | sha256sum -c - >/dev/null) || { echo "checksum mismatch for $TARBALL"; exit 1; }
tar -xJf "$CACHE/$TARBALL" -C "$CACHE" "${TARBALL%.tar.xz}/bin/node" "${TARBALL%.tar.xz}/LICENSE"
install -m 755 "$CACHE/${TARBALL%.tar.xz}/bin/node" "$STAGE/opt/v-pie/node"
install -m 644 "$CACHE/${TARBALL%.tar.xz}/LICENSE" "$STAGE/opt/v-pie/NODE-LICENSE"

echo "› desktop integration"
install -Dm755 packaging/v-pie.sh "$STAGE/usr/bin/v-pie"
install -Dm644 packaging/v-pie.desktop "$STAGE/usr/share/applications/v-pie.desktop"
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
Depends: curl
Recommends: xdg-utils, git
Maintainer: V-Pie <hello@v-pie.local>
Description: Agent squads that build together
 V-Pie runs a squad of AI agents that split a task, build it in a shared
 workspace and talk in a social-style feed. Includes a live build flow,
 human-in-the-loop inbox, review, traces, evals, automations, a skills
 library, MCP connections, prompt caching and budgets.
 Runs locally at http://localhost:4747. Bundles its own Node.js runtime.
CTRL
cat > "$STAGE/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q /usr/share/icons/hicolor || true
echo "V-Pie installed. Run 'v-pie' or open it from your app menu."
echo "Optional: start on login with 'systemctl --user enable --now v-pie'."
POST
chmod 755 "$STAGE/DEBIAN/postinst"

dpkg-deb --build --root-owner-group "$STAGE" "$OUT/v-pie_${VERSION}_${ARCH}.deb" >/dev/null
echo "✓ $OUT/v-pie_${VERSION}_${ARCH}.deb ($(du -h "$OUT/v-pie_${VERSION}_${ARCH}.deb" | cut -f1))"
