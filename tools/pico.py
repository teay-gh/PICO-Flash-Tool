"""Windows BOOTSEL detection and MicroPython file transfer for the Electron app."""

import ctypes
from contextlib import suppress
import json
import os
from pathlib import Path, PurePosixPath
import struct
import sys
import time
import uuid

sys.path.insert(0, str(Path(__file__).with_name("vendor")))
from serial.tools import list_ports
from mpremote.transport_serial import SerialTransport


PICO_VID = 0x2E8A
BOOTSEL_LABELS = {"RPI-RP2", "RP2350"}
# Boot ROM family IDs from pico-sdk's boot/uf2.h.
BOOTSEL_FAMILIES = {
    "RPI-RP2": {0xE48BFF56},
    "RP2350": set(range(0xE48BFF57, 0xE48BFF5C)),
}


def emit(stage, progress, message, level="info"):
    print(json.dumps(dict(stage=stage, progress=progress, message=message, level=level)), flush=True)


def drives():
    kernel = ctypes.windll.kernel32
    kernel.SetErrorMode(0x0001 | 0x8000)
    mask = kernel.GetLogicalDrives()
    found = []
    for index in range(26):
        if not mask & (1 << index):
            continue
        letter = chr(65 + index) + ":"
        root = letter + "\\"
        if kernel.GetDriveTypeW(root) not in (2, 3):
            continue
        label = ctypes.create_unicode_buffer(261)
        volume_id = ctypes.c_uint32()
        if not kernel.GetVolumeInformationW(root, label, len(label), ctypes.byref(volume_id), None, None, None, 0):
            continue
        if label.value.upper() not in BOOTSEL_LABELS:
            continue
        try:
            with (Path(root) / "INFO_UF2.TXT").open("rb") as info:
                marker = info.read(2048).decode("ascii", errors="replace")
        except OSError:
            continue
        if "UF2 Bootloader" not in marker and not any(line.startswith("Board-ID:") for line in marker.splitlines()):
            continue
        board = next((line.partition(":")[2].strip() for line in marker.splitlines() if line.startswith("Board-ID:")), "")
        found.append(dict(letter=letter, label=label.value, board=board, volume=volume_id.value))
    return found


def pico_ports():
    return {
        (port.device, port.serial_number or "", port.pid)
        for port in list_ports.comports() if port.vid == PICO_VID
    }


def pick_drive():
    candidates = drives()
    if not candidates:
        raise RuntimeError("未识别到处于 BOOTSEL 模式的 Pico。请按住 BOOTSEL 后重新接入。")
    if len(candidates) != 1:
        raise RuntimeError("检测到多块处于 BOOTSEL 模式的 Pico，请只保留要烧录的开发板。")
    return candidates[0]


def validate_firmware(source, drive):
    expected = source.stat().st_size
    if not expected or expected % 512:
        raise RuntimeError("UF2 文件大小无效，请重新导入固件。")
    families = set()
    with source.open("rb") as stream:
        for index in range(expected // 512):
            block = stream.read(512)
            first, second, flags, _, payload, number, count, family = struct.unpack_from("<8I", block)
            last, = struct.unpack_from("<I", block, 508)
            if (first, second, last) != (0x0A324655, 0x9E5D5157, 0x0AB16F30) or payload > 476 or number >= count:
                raise RuntimeError(f"UF2 块 {index + 1} 无效，请重新导入固件。")
            if flags & 0x2000 and not flags & 0x1:
                families.add(family)
    label = drive["label"].upper()
    if families and label in BOOTSEL_FAMILIES and families.isdisjoint(BOOTSEL_FAMILIES[label]):
        raise RuntimeError(f"UF2 芯片系列与 {drive['letter']} {label} 不匹配。")
    return expected


def is_present(drive):
    return any(item["letter"] == drive["letter"] and item["volume"] == drive["volume"] for item in drives())


def write_firmware(filename, expected_drive=None):
    source = Path(filename)
    drive = pick_drive()
    if expected_drive is not None and drive != expected_drive:
        raise RuntimeError("BOOTSEL 设备发生变化，请重新连接目标 Pico 后再烧录。")
    size = validate_firmware(source, drive)
    if pick_drive() != drive:
        raise RuntimeError("BOOTSEL 设备发生变化，请重新连接目标 Pico 后再烧录。")
    emit("写入 UF2", 8, f"正在将 {source.name} 写入 {drive['letter']} {drive['label']}。")
    destination = Path(drive["letter"] + "\\") / "pico-flash.uf2"
    written = 0
    with source.open("rb") as input_file, destination.open("wb", buffering=0) as output:
        while chunk := input_file.read(65536):
            length = output.write(chunk)
            if length != len(chunk):
                raise RuntimeError("UF2 复制中断，请重新进入 BOOTSEL 后重试。")
            written += length
            emit("写入 UF2", 8 + round(29 * written / size), "")
        try:
            os.fsync(output.fileno())
        except OSError:
            # The bootloader can eject the volume immediately after the final block.
            time.sleep(0.5)
            if is_present(drive):
                raise
    emit("等待重启", 39, "UF2 已传输，等待 BOOTSEL 盘符退出。")
    deadline = time.monotonic() + 18
    while is_present(drive):
        if time.monotonic() >= deadline:
            raise RuntimeError("BOOTSEL 盘符未退出，请检查固件是否适用于这块板。")
        time.sleep(0.35)


def wait_for_serial(before):
    emit("等待串口", 45, "等待烧录后的 Pico USB 串口。")
    deadline = time.monotonic() + 45
    last = None
    since = 0
    while time.monotonic() < deadline:
        candidates = pico_ports() - before
        if len(candidates) > 1:
            raise RuntimeError("同时出现多个新 Pico 串口。请重新连接要烧录的板并重试。")
        current = next(iter(candidates), None)
        if current != last:
            last = current
            since = time.monotonic()
        elif current and time.monotonic() - since >= 1.2:
            return current[0]
        time.sleep(0.4)
    raise RuntimeError("未识别到烧录后的 Pico 串口。请确认固件支持 MicroPython USB REPL，再重新烧录。")


def upload_one(board, filename, target):
    source = Path(filename)
    parent = str(PurePosixPath(target).parent)
    temporary = parent.rstrip("/") + "/.pico-" + uuid.uuid4().hex[:10]
    backup = temporary + ".bak"
    if board.fs_isdir(target):
        raise RuntimeError(f"板载目标已是文件夹：{target}")
    try:
        board.exec(f"_pico_file = open({temporary!r}, 'wb')")
        try:
            with source.open("rb") as stream:
                while chunk := stream.read(512):
                    board.exec(f"if _pico_file.write({chunk!r}) != {len(chunk)}: raise OSError('short write')")
        finally:
            board.exec("_pico_file.close()")
        if board.fs_stat(temporary).st_size != source.stat().st_size:
            raise RuntimeError(f"文件大小校验失败：{target}")
        exists = board.fs_exists(target)
        if exists:
            board.exec(f"os.rename({target!r}, {backup!r})")
        try:
            board.exec(f"os.rename({temporary!r}, {target!r})")
        except Exception:
            if exists:
                board.exec(f"os.rename({backup!r}, {target!r})")
            raise
    except Exception:
        with suppress(Exception):
            board.fs_rmfile(temporary)
        raise
    if exists:
        board.fs_rmfile(backup)


def upload_files(serial, files, directories=()):
    emit("连接串口", 51, f"正在连接 {serial} 的 MicroPython REPL。")
    try:
        board = SerialTransport(serial, wait=2, timeout=0.2)
    except Exception as error:
        raise RuntimeError(f"无法打开 {serial}。请关闭占用该串口的程序：{error}") from error
    resetting = False
    try:
        board.serial.write_timeout = 3
        try:
            board.enter_raw_repl(soft_reset=True)
        except Exception as error:
            raise RuntimeError(f"{serial} 未响应 MicroPython REPL，请确认固件和 USB 串口：{error}") from error
        board.exec("import os")
        created = set()
        total = len(files) + len(directories)

        def ensure_directory(directory):
            if directory not in created:
                if not board.fs_isdir(directory):
                    board.fs_mkdir(directory)
                created.add(directory)

        for index, directory in enumerate(directories):
            emit("创建文件夹", 54 + round(41 * index / total), f"[{index + 1}/{total}] {directory}")
            try:
                ensure_directory(directory)
            except Exception as error:
                raise RuntimeError(f"创建文件夹 {directory} 失败：{error}") from error
        for index, file in enumerate(files):
            target = file["target"]
            step = len(directories) + index
            emit("上传文件", 54 + round(41 * step / total), f"[{step + 1}/{total}] {target}")
            try:
                for parent in reversed(PurePosixPath(target).parents[:-1]):
                    ensure_directory(str(parent))
                upload_one(board, file["local"], target)
            except Exception as error:
                raise RuntimeError(f"写入 {target} 失败：{error}") from error
        emit("重启开发板", 97, "文件已写入，正在启动开发板。")
        board.exec_raw_no_follow("import machine; machine.reset()")
        resetting = True
    finally:
        if not resetting and board.in_raw_repl:
            with suppress(OSError):
                board.exit_raw_repl()
        try:
            board.close()
        except OSError:
            if not resetting:
                raise


def flash(plan):
    mode = plan["mode"]
    if mode not in ("combined", "firmware"):
        raise RuntimeError("烧录方式无效。")
    before = pico_ports() if mode == "combined" else set()
    write_firmware(plan["firmware"], plan.get("expectedDrive"))
    if mode == "combined":
        port = wait_for_serial(before)
        upload_files(port, plan["files"], plan["directories"])
    emit("烧录完成", 100, "烧录完成。", "ok")


if __name__ == "__main__":
    try:
        if sys.argv[1] == "scan":
            detected = drives()
            print(json.dumps(dict(count=len(detected), drives=detected)))
        else:
            flash(json.loads(sys.stdin.buffer.readline().decode("utf-8")))
    except Exception as error:
        emit("烧录失败", None, str(error), "error")
        sys.exit(1)
