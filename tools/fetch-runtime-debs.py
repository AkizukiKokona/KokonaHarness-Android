"""Fetch pinned Android arm64 binaries into BUILD_DIR/node26151."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import urllib.request

packages = {
    "c-ares": [
        "pool/main/c/c-ares/c-ares_1.34.9_aarch64.deb",
        "623d84855e176f3f2a415d24c0e1d2f529356f4b5439bb3313e6d7ff0da4585c"
    ],
    "libicu": [
        "pool/main/libi/libicu/libicu_79.1_aarch64.deb",
        "83c980a010e957738e3567127801d66a1b9bd7e404a4fda98788048ee57d606c"
    ],
    "libsqlite": [
        "pool/main/libs/libsqlite/libsqlite_3.55.0_aarch64.deb",
        "0c8374c392f60b43eb61437dae1b30d1a45807960a6b80f356a398b6b722ea3a"
    ],
    "nodejs": [
        "pool/main/n/nodejs/nodejs_26.15.1_aarch64.deb",
        "bd130fc00e08c570b8e4f0041b884fc949e359ce259981417a954588e27f94c5"
    ],
    "openssl": [
        "pool/main/o/openssl/openssl_1:4.1.1_aarch64.deb",
        "7fc9cc8ce4e8212cabb70d782dbfdebffab1a42a5f9aee15b706be19e51a5368"
    ],
    "ripgrep": [
        "pool/main/r/ripgrep/ripgrep_16.0.0_aarch64.deb",
        "b24d44fd66baf62aeee78c12fabe9dcac6424add0daa271645312d4276be9f59"
    ]
}
root = Path(sys.argv[1]) / "node26151"
mirror = os.environ.get("TERMUX_MIRROR", "https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main")
for name, (path, digest) in packages.items():
    out = root if name == "nodejs" else root / name
    out.mkdir(parents=True, exist_ok=True)
    deb = out / "pkg.deb"
    urllib.request.urlretrieve(f"{mirror}/{path}", deb)
    if hashlib.sha256(deb.read_bytes()).hexdigest() != digest:
        raise ValueError(f"{name} checksum mismatch")
    # bsdtar reads both the Debian ar container and its compressed tar.
    tar = os.environ.get("BSDTAR", "tar.exe" if os.name == "nt" else "bsdtar")
    subprocess.run([tar, "-xf", deb.name, "data.tar.*"], cwd=out, check=True)
    data, = out.glob("data.tar.*")
    files = {
        "nodejs": ["bin/node"],
        "ripgrep": ["bin/rg"],
        "openssl": ["lib/libssl.so.4", "lib/libcrypto.so.4"],
        "c-ares": ["lib/libcares.so"],
        "libsqlite": ["lib/libsqlite3.so.3.55.0"],
        "libicu": [f"lib/libicu{part}.so.79.1" for part in ("uc", "data", "i18n")],
    }
    members = ["./data/data/com.termux/files/usr/" + f for f in files[name]]
    subprocess.run([tar, "-xf", data.name, *members], cwd=out, check=True)
