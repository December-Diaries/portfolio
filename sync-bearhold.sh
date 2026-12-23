# re-copy the Bearhold game from ~/projects/bear-territory into ./bearhold
set -euo pipefail
cd "$(dirname "$0")"
SRC="${1:-$HOME/projects/bear-territory}"
DEST="./bearhold"

[ -f "$SRC/index.html" ] || { echo "error: $SRC/index.html not found" >&2; exit 1; }

rm -rf "$DEST"
mkdir -p "$DEST"
cp "$SRC/index.html" "$SRC/styles.css" "$DEST/"
cp -r "$SRC/src" "$SRC/vendor" "$DEST/"
echo "Synced Bearhold from $SRC -> $DEST"
find "$DEST" -maxdepth 1 -mindepth 1 -printf '  %f\n' | sort
