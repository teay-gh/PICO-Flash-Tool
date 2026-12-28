"""Read and write portable PICO project packages without extracting archive paths."""

import hashlib
import json
from pathlib import Path
import re
import stat
import sys
from zipfile import BadZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile


FORMAT = "pico-flash-studio/project"
VERSION = 1
MAX_ASSETS = 10_000
MAX_DATA = 256 * 1024 * 1024
MAX_MANIFEST = 8 * 1024 * 1024
MANIFEST = "project.json"


def validate_entry_name(name):
    if not isinstance(name, str) or re.search(r'[\\:<>"|?*\x00-\x1f]', name):
        raise ValueError("项目包包含无效的文件路径。")
    category, *parts = name.split("/")
    if category not in {"uf2", "main", "file"} or not parts or any(part in {"", ".", ".."} for part in parts):
        raise ValueError("项目包包含无效的文件路径。")


def check_header(manifest):
    if not isinstance(manifest, dict) or manifest.get("format") != FORMAT:
        raise ValueError("这不是 PICO 烧录工具的项目包。")
    if type(manifest.get("version")) is not int or manifest["version"] != VERSION:
        raise ValueError("项目包版本不受支持。")
    assets = manifest.get("assets")
    if not isinstance(assets, list) or len(assets) > MAX_ASSETS or not all(isinstance(asset, dict) for asset in assets):
        raise ValueError("项目包的文件清单无效或条目过多。")
    return assets


def transfer(source, destination, max_size):
    digest = hashlib.sha256()
    size = 0
    while chunk := source.read(1024 * 1024):
        size += len(chunk)
        if size > max_size:
            raise ValueError("项目包的文件大小超出清单或限制。")
        digest.update(chunk)
        if destination is not None:
            destination.write(chunk)
    return size, digest.hexdigest()


def export_package(archive, manifest, sources):
    remaining = MAX_DATA
    assets = check_header(manifest)
    with ZipFile(archive, "x", compression=ZIP_DEFLATED, compresslevel=6) as package:
        for asset, filename in zip(assets, sources, strict=True):
            if asset["kind"] == "folder":
                continue
            name = asset["entry"]
            validate_entry_name(name)
            with Path(filename).open("rb") as source, package.open(name, "w") as destination:
                asset["size"], asset["sha256"] = transfer(source, destination, remaining)
            remaining -= asset["size"]
        raw = json.dumps(manifest, ensure_ascii=False).encode("utf-8")
        if len(raw) > MAX_MANIFEST:
            raise ValueError("项目清单过大。")
        package.writestr(MANIFEST, raw)
    return {"ok": True}


def archive_inventory(package):
    entries = package.infolist()
    if len(entries) > MAX_ASSETS + 1:
        raise ValueError("项目包条目过多。")
    inventory = {}
    for info in entries:
        name = info.filename
        if name != MANIFEST:
            validate_entry_name(name)
        unix_type = stat.S_IFMT(info.external_attr >> 16)
        if (name != info.orig_filename or name in inventory or info.is_dir()
                or unix_type not in (0, stat.S_IFREG) or info.flag_bits & 1
                or info.compress_type not in (ZIP_STORED, ZIP_DEFLATED)):
            raise ValueError("项目包包含重复、加密或不支持的条目。")
        inventory[name] = info
    if MANIFEST not in inventory or inventory[MANIFEST].file_size > MAX_MANIFEST:
        raise ValueError("项目包缺少有效的 project.json 清单。")
    return inventory


def read_package(archive, fingerprint=None, targets=None):
    filename = Path(archive)
    if not filename.is_file() or filename.stat().st_size > MAX_DATA + MAX_MANIFEST + 16 * 1024 * 1024:
        raise ValueError("项目包不存在或超过体积限制。")
    with ZipFile(filename, "r") as package:
        inventory = archive_inventory(package)
        raw = package.read(inventory.pop(MANIFEST))
        digest = hashlib.sha256(raw).hexdigest()
        if fingerprint is not None and digest != fingerprint:
            raise ValueError("项目包在审查后发生变化，请重新选择。")
        manifest = json.loads(raw.decode("utf-8"))
        assets = check_header(manifest)
        remaining = MAX_DATA
        files = []
        for index, asset in enumerate(assets):
            if asset.get("kind") == "folder":
                if "entry" in asset:
                    raise ValueError("文件夹在项目包清单中包含多余的文件记录。")
                continue
            name = asset.get("entry")
            validate_entry_name(name)
            info = inventory.pop(name, None)
            size = asset.get("size")
            sha256 = asset.get("sha256")
            if (info is None or type(size) is not int or not 0 <= size <= remaining or info.file_size != size
                    or not isinstance(sha256, str) or not re.fullmatch(r"[0-9a-f]{64}", sha256)):
                raise ValueError(f"项目包的文件清单或文件大小无效：{name}")
            remaining -= size
            files.append((index, info, size, sha256))
        if inventory:
            raise ValueError("项目包含有未列入清单的文件。")

        for index, info, size, sha256 in files:
            with package.open(info) as source:
                if targets is None:
                    actual = transfer(source, None, size)
                else:
                    # These local paths come from the app, never from the ZIP names.
                    filename = Path(targets[index])
                    filename.parent.mkdir(parents=True, exist_ok=True)
                    with filename.open("xb") as destination:
                        actual = transfer(source, destination, size)
            if actual != (size, sha256):
                raise ValueError(f"文件完整性校验失败：{info.filename}")
    return {"manifest": manifest, "fingerprint": digest} if targets is None else {"ok": True}


if __name__ == "__main__":
    try:
        request = json.loads(sys.stdin.buffer.readline().decode("utf-8"))
        if sys.argv[1] == "package-export":
            result = export_package(**request)
        else:
            result = read_package(**request)
        print(json.dumps(result), flush=True)
    except (BadZipFile, UnicodeError, json.JSONDecodeError, NotImplementedError):
        print(json.dumps({"level": "error", "message": "项目包已损坏或格式无效。"}), flush=True)
        sys.exit(1)
    except (OSError, RuntimeError, ValueError) as error:
        print(json.dumps({"level": "error", "message": str(error)}), flush=True)
        sys.exit(1)
