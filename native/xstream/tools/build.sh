#!/bin/sh
# Builds animotion-xstream for the head unit (x86-64, glibc 2.27) on a newer Linux, then refuses a binary that needs
# anything newer than glibc 2.27. Run from anywhere: sh native/xstream/tools/build.sh
set -e
D=$(cd "$(dirname "$0")/.." && pwd)
LIBDL=$(ls /usr/lib/x86_64-linux-gnu/libdl.so.2 /lib/x86_64-linux-gnu/libdl.so.2 2>/dev/null | head -1)
${CC:-gcc} -O2 -std=gnu11 -Wall -Wextra -Wno-unused-parameter -fPIE -pie -nostartfiles -U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 \
  -fno-stack-protector -fno-asynchronous-unwind-tables -o "$D/animotion-xstream" "$D/src/xstream.c" \
  -Wl,--dynamic-linker=/lib/ld-linux-x86-64.so.2 \
  -Wl,--no-as-needed "$LIBDL" -Wl,-z,relro,-z,now,--hash-style=both,-z,noexecstack -s
# the head unit's program loader is /lib/ld-linux-x86-64.so.2 (it has no /lib64: a binary asking for
# /lib64/ld-linux-x86-64.so.2 cannot start there, which is what 0.1.0 did)
LOADER=$(readelf -l "$D/animotion-xstream" | sed -n 's/.*interpreter: \(.*\)]/\1/p')
[ "$LOADER" = "/lib/ld-linux-x86-64.so.2" ] || { echo "loader $LOADER: the head unit's is /lib/ld-linux-x86-64.so.2"; exit 1; }
# every glibc symbol version it needs: GLIBC_2.27 at most (and no GLIBC_ABI_DT_RELR)
NEED=$(objdump -T "$D/animotion-xstream" | grep -o 'GLIBC_[0-9A-Z_.]*' | sort -u)
BAD=$(echo "$NEED" | awk -F'[_.]' '/ABI/ { print; next } { if ($2 > 2 || ($2 == 2 && $3 > 27)) print }')
if [ -n "$BAD" ]; then echo "needs a newer glibc than the head unit's 2.27:"; echo "$BAD"; objdump -T "$D/animotion-xstream" | grep -E "$(echo $BAD | tr ' ' '|')"; exit 1; fi
echo "animotion-xstream: $(stat -c %s "$D/animotion-xstream") bytes, loader $LOADER, glibc versions: $(echo $NEED | tr '\n' ' ')"
objdump -p "$D/animotion-xstream" | grep NEEDED
# The test clip (not rebuilt here):
#   ffmpeg -f lavfi -i "testsrc2=size=1280x720:rate=60,noise=alls=10:allf=t" -t 6 -c:v libx264 -preset veryfast \
#     -profile:v high -level 4.2 -pix_fmt yuv420p -b:v 5M -maxrate 6M -bufsize 3M \
#     -x264-params "keyint=360:bframes=0:repeat-headers=1" -f h264 test.h264
