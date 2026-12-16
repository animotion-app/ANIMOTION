#!/bin/sh
# Builds animotion-xstream for the head unit (x86-64, glibc 2.27) on a newer Linux (this one: Ubuntu 24.04, gcc 13,
# glibc 2.39), and refuses a binary that needs anything newer than glibc 2.27.
#
# 0.2.0 links libdatachannel (WebRTC: MPL 2.0, with libjuice MPL 2.0, usrsctp BSD 3, libsrtp BSD 3, plog MIT,
# nlohmann json MIT), OpenSSL 3 (Apache 2.0) and libstdc++ / libgcc (GPL with the runtime exception) statically. What
# those reference of glibc newer than 2.27 (pthread_* and dl* moved into libc at 2.34, stat at 2.33, C23's strtol at
# 2.38, arc4random at 2.36, ...) is renamed in copies of the archives (objcopy --redefine-syms: name -> xs_name), and
# src/glibc227.c gives each xs_name: the same function at its old version, or a stand-in. The program brings its own
# start (src/xstream.c), linked against glibc 2.27's way of starting, and asks for the head unit's program loader,
# /lib/ld-linux-x86-64.so.2 (it has no /lib64).
#
#   sh native/xstream/tools/build.sh          (LDC=<dir>: an existing libdatachannel checkout and build)
set -e
D=$(cd "$(dirname "$0")/.." && pwd)
W=${WORK:-/tmp/xstream-build}; mkdir -p "$W"
LDC=${LDC:-$W/libdatachannel}
ML=/usr/lib/x86_64-linux-gnu; GL=$(dirname "$(gcc -print-libgcc-file-name)")
if [ ! -f "$LDC/build/libdatachannel-static.a" ]; then
  [ -d "$LDC" ] || git clone -q --depth 1 --branch v0.22.6 https://github.com/paullouisageneau/libdatachannel "$LDC"
  (cd "$LDC" && git submodule update -q --init --depth 1 deps/libjuice deps/usrsctp deps/libsrtp deps/plog deps/json)
  mkdir -p "$LDC/build"
  (cd "$LDC/build" && cmake .. -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DNO_WEBSOCKET=ON -DNO_EXAMPLES=ON -DNO_TESTS=ON \
     -DOPENSSL_USE_STATIC_LIBS=ON -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
     -DCMAKE_C_FLAGS="-U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 -fno-stack-protector" -DCMAKE_CXX_FLAGS="-U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 -fno-stack-protector" >/dev/null \
     && make -j"$(nproc)" datachannel-static >/dev/null)
fi
B=$LDC/build
CF="-O2 -std=gnu11 -Wall -Wextra -Wno-unused-parameter -fPIE -U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 -fno-stack-protector"
gcc $CF -I"$LDC/include" -I"$D/src" -c "$D/src/xstream.c" -o "$W/xstream.o"
gcc $CF -c "$D/src/glibc227.c" -o "$W/glibc227.o"
ARS="$B/libdatachannel-static.a $B/deps/libjuice/libjuice-static.a $B/deps/libsrtp/libsrtp2.a $B/deps/usrsctp/usrsctplib/libusrsctp.a $ML/libssl.a $ML/libcrypto.a $GL/libstdc++.a $GL/libgcc_eh.a $GL/libgcc.a"
link() {  # $1: output, $2: the directory of the (renamed) archives, $3: the program's object
  gcc -pie -nostartfiles -nodefaultlibs -Wl,--dynamic-linker=/lib/ld-linux-x86-64.so.2 -Wl,-z,relro,-z,now,--hash-style=both,-z,noexecstack \
    -o "$1" "$(gcc -print-file-name=crtbeginS.o)" "$3" "$W/glibc227.o" $(for a in $ARS; do echo "$2/$(basename "$a")"; done) \
    -Wl,--no-as-needed "$ML/libpthread.so.0" "$ML/libdl.so.2" -lm -lc "$(gcc -print-file-name=crtendS.o)"
}
mkdir -p "$W/orig" "$W/ren"; for a in $ARS; do cp "$a" "$W/orig/"; done
# 1. linked as they are: which glibc symbols newer than 2.27
link "$W/first" "$W/orig" "$W/xstream.o"
objdump -T "$W/first" | awk '/GLIBC_2\.(2[89]|3[0-9])/ { print $NF }' | sort -u > "$W/newer.txt"
# 2. each renamed to xs_<name>, which glibc227.c must give
: > "$W/rename.txt"; MISSING=""
for s in $(cat "$W/newer.txt"); do
  if nm "$W/glibc227.o" | grep -q " [TDB] xs_$s\$"; then echo "$s xs_$s" >> "$W/rename.txt"; else MISSING="$MISSING $s"; fi
done
[ -z "$MISSING" ] || { echo "glibc227.c gives no stand-in for:$MISSING"; exit 1; }
for a in $ARS; do objcopy --redefine-syms="$W/rename.txt" "$W/orig/$(basename "$a")" "$W/ren/$(basename "$a")"; done
objcopy --redefine-syms="$W/rename.txt" "$W/xstream.o" "$W/xstream.ren.o"
link "$D/animotion-xstream" "$W/ren" "$W/xstream.ren.o"
strip "$D/animotion-xstream"
# 3. the checks: the loader, glibc 2.27 at most, the libraries it needs
LOADER=$(readelf -l "$D/animotion-xstream" | sed -n 's/.*interpreter: \(.*\)]/\1/p')
[ "$LOADER" = "/lib/ld-linux-x86-64.so.2" ] || { echo "loader $LOADER: the head unit's is /lib/ld-linux-x86-64.so.2"; exit 1; }
NEED=$(objdump -T "$D/animotion-xstream" | grep -o 'GLIBC_[0-9A-Z_.]*' | sort -u)
BAD=$(echo "$NEED" | awk -F'[_.]' '/ABI/ { print; next } { if ($2 > 2 || ($2 == 2 && $3 > 27)) print }')
if [ -n "$BAD" ]; then echo "needs a newer glibc than the head unit's 2.27:"; echo "$BAD"; objdump -T "$D/animotion-xstream" | grep -E "$(echo $BAD | tr ' ' '|')"; exit 1; fi
echo "animotion-xstream: $(stat -c %s "$D/animotion-xstream") bytes, loader $LOADER, glibc versions: $(echo $NEED | tr '\n' ' '), renamed: $(wc -l < "$W/rename.txt")"
objdump -p "$D/animotion-xstream" | grep NEEDED
# The test clip (not rebuilt here):
#   ffmpeg -f lavfi -i "testsrc2=size=1280x720:rate=60,noise=alls=10:allf=t" -t 6 -c:v libx264 -preset veryfast \
#     -profile:v high -level 4.2 -pix_fmt yuv420p -b:v 5M -maxrate 6M -bufsize 3M \
#     -x264-params "keyint=360:bframes=0:repeat-headers=1" -f h264 test.h264
