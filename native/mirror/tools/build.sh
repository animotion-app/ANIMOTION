#!/bin/sh
# Builds animotion-mirror (GPL-3.0) as one static program (musl libc: nothing of the head unit's glibc 2.27 is needed),
# from UxPlay's protocol library at a pinned commit, libplist 2.6.0 (LGPL-2.1) and OpenSSL 3.0.15 (Apache 2.0), plus
# this folder's src/. The result goes to native/xstream/animotion-mirror (installed with the video helper, which
# starts it; the two only talk through pipes).
#
#   sh native/mirror/tools/build.sh        (needs musl-gcc: apt install musl-tools; git, cmake-free, autotools for libplist)
set -e
D=$(cd "$(dirname "$0")/.." && pwd)
W=${WORK:-/tmp/mirror-build}; mkdir -p "$W"
UXPLAY_COMMIT=026f9ba                                     # FDH2/UxPlay, Dec 2026
P=$W/musl; KH=$W/kh; CC="musl-gcc -isystem $KH"
mkdir -p "$KH"; for l in linux:/usr/include/linux asm:/usr/include/x86_64-linux-gnu/asm asm-generic:/usr/include/asm-generic; do
  [ -e "$KH/${l%%:*}" ] || ln -s "${l#*:}" "$KH/${l%%:*}"; done     # (the kernel's headers, which musl-gcc leaves out)
if [ ! -f "$P/lib/libcrypto.a" ]; then
  [ -d "$W/openssl" ] || git clone -q --depth 1 --branch openssl-3.0.15 https://github.com/openssl/openssl.git "$W/openssl"
  (cd "$W/openssl" && CC="$CC" ./Configure linux-x86_64 no-shared no-tests no-afalgeng no-ktls no-async no-dso no-engine no-ui-console \
     -static --prefix="$P" --libdir=lib >/dev/null && make -j"$(nproc)" build_libs >/dev/null && make install_dev >/dev/null)
fi
if [ ! -f "$P/lib/libplist-2.0.a" ]; then
  [ -d "$W/libplist" ] || git clone -q --depth 1 --branch 2.6.0 https://github.com/libimobiledevice/libplist.git "$W/libplist"
  (cd "$W/libplist" && echo 2.6.0 > .tarball-version && NOCONFIGURE=1 ./autogen.sh >/dev/null && CC="$CC" ./configure --prefix="$P" --enable-static --disable-shared \
     --without-cython --without-tests >/dev/null && make -j"$(nproc)" >/dev/null && make install >/dev/null)
fi
if [ ! -d "$W/UxPlay" ]; then git clone -q https://github.com/FDH2/UxPlay.git "$W/UxPlay"; fi
(cd "$W/UxPlay" && git checkout -q "$UXPLAY_COMMIT")
U=$W/UxPlay/lib
CF="-O2 -std=gnu11 -fPIE -DSTANDALONE -D__STDC_CONSTANT_MACROS -D__STDC_LIMIT_MACROS -DTARGET_POSIX -D_LINUX -D_REENTRANT -D_GNU_SOURCE \
    -D_LARGEFILE64_SOURCE -D_FILE_OFFSET_BITS=64 -DNOHOLD -DPLIST_210 -DPLIST_230 -DOPENSSL_API_COMPAT=0x10101000L -DUXPLAY_COMMIT=\"$UXPLAY_COMMIT\" \
    -w -I$U -I$U/playfair -I$U/fairplay_v2 -I$U/llhttp -I$P/include"
O=$W/obj; rm -rf "$O"; mkdir -p "$O"
n=0
for f in "$U"/*.c "$U"/playfair/*.c "$U"/fairplay_v2/*.c "$U"/llhttp/*.c "$D"/src/*.c; do
  n=$((n+1)); $CC $CF -c "$f" -o "$O/$n-$(basename "$f" .c).o"
done
$CC -static -O2 -o "$D/../xstream/animotion-mirror" "$O"/*.o "$P/lib/libplist-2.0.a" "$P/lib/libcrypto.a" -lpthread -lm
strip "$D/../xstream/animotion-mirror"
file "$D/../xstream/animotion-mirror" | grep -q "statically linked" || { echo "not static"; exit 1; }
echo "animotion-mirror: $(stat -c %s "$D/../xstream/animotion-mirror") bytes, static (musl), UxPlay $UXPLAY_COMMIT"
