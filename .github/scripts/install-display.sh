#!/usr/bin/env bash
# What shows Mojang's client on a runner: a hidden display, a window manager, a hand for the mouse and the keyboard, and
# OpenGL on the processor.
#
#   install-display.sh fetch <folder>            downloads the packages this machine lacks into <folder>
#   install-display.sh install <folder> <file>   installs them from there, or from Ubuntu's servers if that fails
#
# `install` runs beside other things. It writes its exit status in <file> once it is done, and what was said in
# <file>.log. real-client.js --tools <file> waits for it.
set -uo pipefail

packages=(xvfb openbox xdotool x11-utils x11-xserver-utils imagemagick unzip
  libgl1 libgl1-mesa-dri libglx-mesa0 libegl1 libegl-mesa0 libgles2 mesa-utils mesa-vulkan-drivers libvulkan1
  libxxf86vm1 libxrandr2 libxcursor1 libxinerama1 libxi6 libxtst6 libxext6 libxrender1 libxkbcommon0 libxss1 libasound2t64 libopenal1)

# A server that says nothing for ten seconds is asked again.
apt() { sudo apt-get -q -o Acquire::Retries=5 -o Acquire::http::Timeout=10 -o Acquire::https::Timeout=10 "$@"; }

# One of them says that it breaks an older one that is here. apt takes that as the first option does. The second doesn't wait
# for the disk after each file, which only matters to a machine that is still there after a power cut.
from_folder() { ls "$1"/*.deb > /dev/null 2>&1 && time sudo dpkg --install --auto-deconfigure --force-unsafe-io "$1"/*.deb; }
# After a dpkg that failed, some packages may be there without what they need.
from_ubuntu() { apt update && apt install -y --fix-broken --no-install-recommends && apt install -y --no-install-recommends "${packages[@]}"; }

case "${1:-}" in
  fetch)
    set -e
    folder="${2:?usage: install-display.sh fetch <folder>}"
    mkdir -p "$folder/partial"
    apt update
    apt install -y --no-install-recommends --download-only -o Dir::Cache::archives="$folder" "${packages[@]}"
    sudo rm -rf "$folder/partial" "$folder/lock"
    sudo chown -R "$(id -u)" "$folder"
    ls "$folder" | wc -l
    ;;
  install)
    folder="${2:?usage: install-display.sh install <folder> <file>}"
    file="${3:?usage: install-display.sh install <folder> <file>}"
    {
      # Nobody reads the manuals, and indexing them takes seconds.
      sudo rm -f /var/lib/man-db/auto-update
      from_folder "$folder" || from_ubuntu
    } > "$file.log" 2>&1 < /dev/null
    status=$?
    # Whole or not at all: somebody is waiting for it.
    echo "$status" > "$file.new" && mv "$file.new" "$file"
    exit "$status"
    ;;
  *) echo "usage: install-display.sh fetch <folder> | install <folder> <file>" >&2; exit 2 ;;
esac
