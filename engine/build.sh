#!/bin/sh
# ./build.sh            builds bin/owl-engine: the network part in Rust, then the program in Blood with that part in it
# ./build.sh test DIR   builds DIR/owl-engine for checks/wire.py, which trusts a root certificate of the tests
set -eu
cd "$(dirname "$0")"
# The oldest macOS that Blood builds for.
export MACOSX_DEPLOYMENT_TARGET=15.0
# See README.md for how to get Rust and Blood.
# No paths of this computer in the program. The parts are divided by a character that no path has.
CARGO_ENCODED_RUSTFLAGS=$(printf -- '--remap-path-prefix=%s=rust\037--remap-path-prefix=%s=cargo\037--remap-path-prefix=%s=owl-engine' \
    "$(rustc --print sysroot)" "${CARGO_HOME:-$HOME/.cargo}" "$PWD")
export CARGO_ENCODED_RUSTFLAGS
if [ "${1:-}" = test ]; then
    # In a copy, so that the test library never lies where the released program is built.
    mkdir -p "$2/src/wire/lib"
    cargo build --release --locked --manifest-path wire/Cargo.toml --features for-tests --target-dir "$2/target"
    cp ./*.blood package.lock "$2/src/"
    cp -R marrow "$2/src/"
    # So that nobody takes it for the released one.
    for f in main agent; do sed 's/"0\.1\.0"/"0.1.0 TEST BUILD"/' $f.blood > "$2/src/$f.blood"; done
    cp "$2/target/release/libowl_wire.a" "$2/src/wire/lib/"
    cd "$2/src"
    exec blood build owl.main -o ../owl-engine
fi
cargo build --release --locked --manifest-path wire/Cargo.toml
mkdir -p wire/lib bin
cp wire/target/release/libowl_wire.a wire/lib/
blood build owl.main -o bin/owl-engine
# Notes for debuggers have such paths too. Not from the library before: that breaks parts of it.
strip -S bin/owl-engine 2>/dev/null
# A Mac runs no changed program without a new signature. This one names nobody, like the one from Blood.
if [ "$(uname)" = Darwin ]; then codesign --force --sign - bin/owl-engine; fi
