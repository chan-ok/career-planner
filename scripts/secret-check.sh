#!/bin/sh
# Run from the repository being checked. Keep downloads outside the worktree.
set -eu
version=8.30.1
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) platform=darwin_arm64; digest=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
  Darwin-x86_64) platform=darwin_x64; digest=dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709 ;;
  Linux-x86_64) platform=linux_x64; digest=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  Linux-aarch64) platform=linux_arm64; digest=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;;
  *) echo 'Unsupported platform for pinned Gitleaks' >&2; exit 1 ;;
esac
cd "$(git rev-parse --show-toplevel)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
archive="gitleaks_${version}_${platform}.tar.gz"
curl --proto '=https' --proto-redir '=https' --retry 3 -fsSL \
  "https://github.com/gitleaks/gitleaks/releases/download/v$version/$archive" -o "$tmp/$archive"
(cd "$tmp" && printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c -)
tar -xzf "$tmp/$archive" -C "$tmp" gitleaks

case "${1:-scan}" in
  scan)
    # Include tracked files only, even in a shallow CI checkout.
    mkdir "$tmp/tree"
    git checkout-index --all --prefix="$tmp/tree/"
    "$tmp/gitleaks" dir --redact --no-banner "$tmp/tree"
    ;;
  install)
    if git config --get core.hooksPath >/dev/null; then
      echo 'Custom hooksPath configured. Keep existing hooks and configure Gitleaks manually.' >&2
      exit 1
    fi
    hooks=$(git rev-parse --git-path hooks)
    mkdir -p "$hooks"
    if [ -e "$hooks/pre-commit" ] && ! grep -qx '# Planner Gitleaks hook' "$hooks/pre-commit"; then
      echo 'An existing pre-commit hook needs manual integration.' >&2
      exit 1
    fi
    install -m 755 "$tmp/gitleaks" "$hooks/planner-gitleaks"
    cat > "$hooks/pre-commit" <<'HOOK'
#!/bin/sh
# Planner Gitleaks hook
exec "$(dirname "$0")/planner-gitleaks" git --pre-commit --staged --redact --no-banner
HOOK
    chmod +x "$hooks/pre-commit"
    ;;
  *) echo 'Usage: secret-check.sh [scan|install]' >&2; exit 2 ;;
esac
