# PICO Flash Tool / PICO 烧录工具

PICO 烧录工具是一款面向 Raspberry Pi Pico 系列开发板的 Windows 桌面应用，用于写入 UF2 固件、上传 MicroPython 程序和管理烧录项目。它适用于单板调试，也支持用同一项目连续烧录多块开发板。

## 功能

- **手动与自动烧录**：自动识别 BOOTSEL 设备，支持仅烧录 UF2 或在烧录后通过串口上传项目文件。
- **项目文件管理**：按 UF2、main 和其他文件分类，支持文件夹、启用和锁定。被移除或覆盖的文件可以从回收站恢复。
- **项目共享**：`.picoproj` 项目包包含项目名称、完整文件和启用状态。导入前校验文件完整性并显示项目预览。
- **桌面界面**：项目管理与烧录使用独立页面，提供烧录进度、会话日志、中英文切换及浅色和深色主题。

## Overview

PICO Flash Tool is a Windows desktop app for flashing UF2 firmware, uploading MicroPython files, and managing Raspberry Pi Pico projects. It supports both single-board development and flashing a series of boards with the same project.

- **Manual and automatic flashing** with BOOTSEL detection, UF2-only flashing, and optional serial file upload.
- **Project file management** with separate UF2, main, and other file categories, folders, file locks, and a Recycle Bin.
- **Portable `.picoproj` packages** with project metadata, file integrity checks, and an import preview.
- **Chinese and English interfaces**, light and dark themes, flash progress, and session logs.
