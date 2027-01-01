#!/bin/sh
# Builds animotion-screen for the head unit (x86-64), statically: nothing of the car's older C library (2.27) is needed.
#   sh native/screen/tools/build.sh
set -e
D=$(cd "$(dirname "$0")/.." && pwd)
gcc -O2 -std=gnu11 -Wall -Wextra -Werror -D_FORTIFY_SOURCE=2 -fstack-protector-strong -static -Wl,-z,noexecstack -o "$D/animotion-screen" "$D/src/screen.c" -lm
strip "$D/animotion-screen"
[ -z "$(readelf -l "$D/animotion-screen" | grep INTERP)" ] || { echo "not static"; exit 1; }
echo "animotion-screen $("$D/animotion-screen" --version): $(stat -c %s "$D/animotion-screen") bytes, static"
