#!/bin/sh
# Builds apps/animotion_arcade/gba.wasm: mGBA 0.10.5's Game Boy Advance core (tools/gba_wasm/mgba: its source files,
# unchanged, Mozilla Public License 2.0, from https://github.com/mgba-emu/mgba tag 0.10.5) and our front end
# (tools/gba_wasm/gba_wasm.c), for plain WebAssembly: the car's Node is 8.16, which has only the first WebAssembly (no
# sign extension, bulk memory, SIMD ...), so everything, the C library too, is built with -mcpu=mvp.
#
# Needs clang and lld 18 (wasm32 and wasm-ld), cmake and ninja, git. It fetches and builds (in $WORK, default /tmp/gbawasm):
#   wasi-libc  (https://github.com/WebAssembly/wasi-libc: Apache-2.0 / MIT; its bulk-memory files built without it)
#   compiler-rt's builtins (https://github.com/llvm/llvm-project llvmorg-18.1.3: Apache-2.0 with LLVM exception)
set -e
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd)
WORK=${WORK:-/tmp/gbawasm}; mkdir -p "$WORK"; cd "$WORK"
M=$HERE/mgba
# 1. compiler-rt's builtins for wasm32 (soft long double and the like the C library needs)
if [ ! -f rtdir/lib/wasip1/libclang_rt.builtins-wasm32.a ]; then
  [ -d llvm-rt ] || { git clone -q --depth 1 --filter=blob:none --sparse --branch llvmorg-18.1.3 https://github.com/llvm/llvm-project llvm-rt; (cd llvm-rt && git sparse-checkout set compiler-rt/lib/builtins); }
  mkdir -p rt rtdir/lib/wasip1
  for f in llvm-rt/compiler-rt/lib/builtins/*.c; do clang --target=wasm32-wasip1 -mcpu=mvp -O2 -fno-builtin -ffreestanding -c "$f" -o "rt/$(basename "$f" .c).o" 2>/dev/null || true; done
  llvm-ar rcs rtdir/lib/wasip1/libclang_rt.builtins-wasm32.a rt/*.o
  cp -r "$(clang -print-resource-dir)/include" rtdir/
fi
# 2. wasi-libc, the oldest WebAssembly only
if [ ! -f sysroot/lib/wasm32-wasip1/libc.a ]; then
  [ -d wasi-libc ] || git clone -q --depth 1 https://github.com/WebAssembly/wasi-libc
  sed -i 's/  target_compile_options(${obj} PRIVATE -mbulk-memory)/  # (no bulk memory)/' wasi-libc/libc-top-half/CMakeLists.txt
  mkdir -p wasi-libc/build && (cd wasi-libc/build && cmake -G Ninja .. -DCMAKE_C_COMPILER=clang -DCMAKE_AR="$(command -v llvm-ar)" -DCMAKE_RANLIB="$(command -v llvm-ranlib)" -DCMAKE_NM="$(command -v llvm-nm)" \
    -DCMAKE_C_FLAGS=-mcpu=mvp -DBUILTINS_LIB="$WORK/rtdir/lib/wasip1/libclang_rt.builtins-wasm32.a" -DBUILD_SHARED=OFF -DSETJMP=OFF -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$WORK/sysroot" >/dev/null && ninja >/dev/null && ninja install >/dev/null)
fi
# 3. mGBA's generated headers, then its GBA core and our front end
mkdir -p gen obj
sed '/#cmakedefine/d' "$M/src/core/flags.h.in" > gen/flags.h
sed -e 's/\${GIT_COMMIT}/0.10.5/;s/\${GIT_COMMIT_SHORT}/0.10.5/;s/\${GIT_BRANCH}/0.10.5/;s/\${GIT_REV}/-1/;s/\${BINARY_NAME}/mgba/;s/\${PROJECT_NAME}/mGBA/;s/\${VERSION_STRING}/0.10.5/' "$M/src/core/version.c.in" > gen/version.c
CFLAGS="--target=wasm32-wasip1 --sysroot=$WORK/sysroot -mcpu=mvp -O3 -fno-exceptions -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS
  -DM_CORE_GBA -DDISABLE_THREADING -DMINIMAL_CORE=2 -DMGBA_STANDALONE -DBUILD_STATIC -DHAVE_STRDUP -DHAVE_STRNDUP -DHAVE_LOCALTIME_R -DHAVE_LOCALE
  -I$M/include -I$M/src -I$WORK/gen -I$M/src/third-party -w"
for f in $(cd "$M" && find src -name '*.c'); do clang $CFLAGS -c "$M/$f" -o "obj/$(echo "$f" | tr '/.' '__').o"; done
clang $CFLAGS -c gen/version.c -o obj/version.o
clang $CFLAGS -c "$HERE/gba_wasm.c" -o obj/gba_wasm.o
clang --target=wasm32-wasip1 --sysroot="$WORK/sysroot" -resource-dir "$WORK/rtdir" -mcpu=mvp -O3 -mexec-model=reactor -Wl,--strip-all \
  -Wl,-z,stack-size=524288 -Wl,--initial-memory=4194304 -Wl,--max-memory=134217728 -o "$REPO/apps/animotion_arcade/gba.wasm" obj/*.o
# the car can't run newer instructions: none may be in it (checked object by object: no link-time optimisation, so the
# module holds exactly their code; disassembling the linked module itself is very slow)
mkdir -p chk && rm -f chk/* && (cd chk && llvm-ar x "$WORK/sysroot/lib/wasm32-wasip1/libc.a" && llvm-ar x "$WORK/rtdir/lib/wasip1/libclang_rt.builtins-wasm32.a")
for f in obj/*.o chk/*; do
  if llvm-objdump -d "$f" 2>/dev/null | grep -qE 'extend(8|16)_s|memory\.(copy|fill)|trunc_sat|v128'; then echo "$f uses newer WebAssembly than the car has" >&2; exit 1; fi
done
ls -la "$REPO/apps/animotion_arcade/gba.wasm"
