'use strict';

const i18n = (() => {
  const pairs = `PICO 烧录工具|PICO Flash Tool
切换为英文|Switch to English
切换为中文|Switch to Chinese
最小化|Minimize
最大化 / 还原|Maximize / Restore
关闭|Close
活动栏|Activity bar
烧录|Flash
项目|Projects
回收站|Recycle Bin
切换浅色主题|Switch to light theme
切换深色主题|Switch to dark theme
导入项目|Import Project
新建项目|New Project
项目列表|Project list
回收站分类|Recycle Bin sections
文件|Files
打开项目工作区|Open Workspace
请先在项目页创建项目。|Create a project first.
前往项目|Go to Projects
烧录文件|Files to Flash
烧录目标|Flash Target
烧录方式|Flash Mode
UF2+文件|UF2 + Files
自动烧录|Auto Flash
开始烧录|Start Flash
烧录日志|Flash Log
等待烧录|Ready to flash
烧录进度|Flash progress
创建一个项目，导入要烧录的文件。|Create a project to add files for flashing.
导出项目|Export Project
重命名项目|Rename Project
移除项目|Remove Project
文件类别|File categories
其他文件|Other Files
搜索文件|Search files
搜索|Search
当前文件夹|Current folder
项目文件仓库|Project files
文件回收站类别|Deleted file categories
刷新|Refresh
恢复所选|Restore Selected
彻底删除所选|Delete Selected Permanently
清空回收站|Empty Recycle Bin
回收站是空的|The Recycle Bin is empty.
取消|Cancel
覆盖|Replace
确定|OK
暂无项目|No projects
{} 项|{} items
{} 个|{}
{} 字节|{} bytes
请在「项目」页添加并启用烧录所需的文件。|Add and enable files in Projects.
请只保留一块处于 BOOTSEL 模式的 Pico。|Connect a single Pico in BOOTSEL mode.
自动烧录中|Auto flashing
识别失败|Detection failed
检测到多块 Pico|Multiple Picos detected
设备就绪|Device ready
请重新接入 Pico|Reconnect the Pico
等待 BOOTSEL 接入|Waiting for BOOTSEL
正在识别|Detecting device
等待连接|Waiting for device
等待烧录任务。|Waiting for a flash job.
停止|Stop
立即停止自动烧录|Stop auto flashing now
正在释放 Pico 的连接|Releasing the Pico connection
识别到一块 BOOTSEL 模式的 Pico 后自动烧录|Flash automatically when a single Pico enters BOOTSEL mode
请先停止自动烧录|Stop auto flashing first
请在项目页启用 UF2 固件|Enable UF2 firmware in Projects
请在项目页启用本次上传的文件|Enable files in Projects
请连接一块处于 BOOTSEL 模式的 Pico|Connect a Pico in BOOTSEL mode
烧录中…|Flashing…
项目名称|Project name
保存|Save
创建|Create
项目已重命名|Project renamed.
项目已创建|Project created.
{} 个 · {} 个文件夹|{} files · {} folders
未启用文件|Disabled files
启用的 UF2|Enabled UF2
启用的 main|Enabled main
无|None
已有同名项目，本次会新增一个独立项目。|A project with this name already exists. Importing creates a separate project.
确认导入项目|Confirm Import
导入|Import
已导入项目。|Project imported.
已导出项目包。|Project package exported.
将整个项目「{}」移入回收站？|Move the entire project “{}” to the Recycle Bin?
移除|Remove
已将项目移入回收站|Project moved to the Recycle Bin.
已停止自动烧录。|Auto flashing stopped.
UF2 固件|UF2 firmware
main 脚本|main script
文件夹|Folder
已锁定|Locked
文件操作|File actions
操作 {}|Actions for {}
已启用|Enabled
未启用|Disabled
文件数|Files
大小|Size
烧录位置|Target path
更新时间|Updated
没有匹配的文件。|No matching files.
右键导入文件或文件夹，也可以拖到此处。|Right-click to import files or folders, or drop them here.
右键导入{}，也可以将单个文件拖到此处。|Right-click to import a {}, or drop a single file here.
已添加 {}|Added {}
发现同名文件或文件夹|Name Conflict
「{}」已锁定。可以用新名称添加。|“{}” is locked. Choose a different name to add this item.
此位置已有「{}」。覆盖会把原项移入回收站。|“{}” already exists here. Replacing it moves the original to the Recycle Bin.
新名称|New name
重命名|Rename
已添加|Added
新建文件夹|New Folder
名称|Name
文件夹已创建|Folder created.
请先在「其他文件」中新建可用的目标文件夹。|Create a destination folder in Other Files first.
目标文件夹|Destination folder
移入文件夹|Move into Folder
移动|Move
已移动|Moved.
打开文件夹|Open Folder
解锁|Unlock
锁定|Lock
停用|Disable
启用|Enable
已重命名|Renamed.
移出文件夹|Move out of Folder
已移出文件夹|Moved out of the folder.
移到回收站|Move to Recycle Bin
已移到回收站|Moved to the Recycle Bin.
导入文件|Import File
导入文件夹|Import Folder
每次请拖入一个文件或文件夹。|Drop one file or folder at a time.
选择 {}|Select {}
恢复|Restore
彻底删除|Delete Permanently
所属项目|Project
原位置|Original path
项目文件|Project files
移入时间|Deleted on
彻底删除「{}」分类中的全部 {} 项？|Permanently delete all {} items in {}?\t2,1
彻底删除「{}」？|Permanently delete “{}”?
彻底删除选中的 {} 项{}？|Permanently delete the {} selected items?
项目已恢复|Project restored.
项目已彻底删除|Project permanently deleted.
已恢复 {} 项|Restored {} items.
已彻底删除 {} 项|Permanently deleted {} items.
PICO 项目包|PICO Project Package
未找到同目录的 Python 运行环境，请运行 Start.bat。|The local Python runtime is missing. Run Start.bat.
操作已停止。|Operation stopped.
项目包操作超时。|Project package operation timed out.
设备扫描超时。|Device scan timed out.
烧录超时，请检查设备连接。|Flashing timed out. Check the USB connection.
后台进程退出（{}）。|The background process exited ({}).
后台进程未返回有效结果。|The background process returned no valid result.
自动烧录 · {}|Auto flash · {}
开始烧录 · {}|Start flash · {}
准备烧录|Preparing to flash
烧录失败|Flash failed
请先停止自动烧录。|Stop auto flashing first.
导入类型无效。|Invalid import type.
Python 脚本|Python script
选择要导入的文件夹|Select a folder to import
选择要导入的文件|Select a file to import
已停止|Stopped
已中断本次自动烧录。|The active auto flash was interrupted.
请等待本次烧录结束。|Wait for the current flash job to finish.
PICO 项目|PICO Project
请重新选择并审查项目包。|Select and review the project package again.
主题无效。|Invalid theme.
语言无效。|Invalid language.
正在释放上一块 Pico 的连接，请稍候。|Waiting for the previous Pico connection to close.
请先选择要自动烧录的项目。|Select a project for auto flashing first.
未知操作。|Unknown operation.
PICO 烧录工具启动失败|Could not start PICO Flash Tool
{}须填写 1–{} 个字符。|{} must be between 1 and {} characters.
项目不存在。|Project not found.
请选择回收站中的项目。|Select a project in the Recycle Bin.
回收站操作无效。|Invalid Recycle Bin action.
部分项目已不在回收站中，请刷新后重试。|Some selected projects are no longer in the Recycle Bin. Refresh and try again.
项目存储位置无效。|Invalid project storage location.
项目已从回收站移除，但部分临时快照未能清理。|The project was removed. Some temporary files could not be cleaned up.
回收站条目已移除，但部分临时快照未能清理。|The items were removed. Some temporary files could not be cleaned up.
烧录方式无效。|Invalid flash mode.
请在 UF2 标签中启用固件。|Enable firmware in the UF2 tab.
请启用要上传的 main 或其他文件。|Enable a main script or other files to upload.
工作区文件不可用：{}|Workspace file unavailable: {}
请输入有效的文件或文件夹名称。|Enter a valid file or folder name.
名称须以 {} 结尾。|The name must end in {}.
该文件或文件夹已不存在。|The file or folder no longer exists.
文件或文件夹已锁定，请先解锁。|Unlock the file or folder first.
请选择一个目标文件夹。|Select a destination folder.
请选择要导入的文件。|Select a file to import.
当前分类只能导入单个文件。|This category only accepts a single file.
请从工作区外导入文件夹。|Choose a folder outside the workspace.
无法导入链接或特殊文件：{}|Cannot import a link or special file: {}
文件夹中存在重名：{}|Duplicate name in folder: {}
此位置已有同名文件或文件夹。|A file or folder with this name already exists here.
请先解锁上级文件夹。|Unlock the parent folder first.
当前文件无法移动。|This file cannot be moved.
无法移入自身或下级文件夹。|A folder cannot be moved into itself or its descendants.
无法覆盖当前文件的上级文件夹。|Cannot replace the parent folder.
回收站中的文件已不存在。|The file is no longer in the Recycle Bin.
回收站位置不在项目工作区内。|The Recycle Bin location is outside the workspace.
回收站文件位置无效。|Invalid location for a recycled file.
回收站快照不是常规文件。|The recycled copy is not a regular file.
回收站快照指向了其他位置。|The recycled copy points to another location.
「其他文件」中的 /main.py 与启用的 main 冲突，请重命名、移入文件夹或停用。|/main.py in Other Files conflicts with the enabled main script. Rename, move, or disable it.
请选择 .picoproj 项目包。|Select a .picoproj project package.
项目包的文件属性无效。|Invalid file attributes in the project package.
项目包的文件夹关系无效。|Invalid folder structure in the project package.
项目包的目录层级过深或存在循环。|The project folder structure is too deep or contains a cycle.
项目包存在同名条目：{}|Duplicate entry in the project package: {}
项目包启用了多个 UF2 或 main。|The project package has multiple enabled UF2 files or main scripts.
项目包格式或版本无效。|Invalid project package format or version.
项目包的项目名称无效。|Invalid project name in the package.
项目包的文件清单与目录结构不一致。|The file manifest and folder structure do not match.
项目文件不可用：{}|Project file unavailable: {}
项目包包含无效的文件路径。|The project package contains an invalid file path.
这不是 PICO 烧录工具的项目包。|This is not a PICO Flash Tool project package.
项目包版本不受支持。|This project package version is not supported.
项目包的文件清单无效或条目过多。|The manifest is invalid or contains too many entries.
项目包的文件大小超出清单或限制。|A file exceeds its declared size or the package limit.
项目清单过大。|The project manifest is too large.
项目包条目过多。|The project package has too many entries.
项目包包含重复、加密或不支持的条目。|The project package contains duplicate, encrypted, or unsupported entries.
项目包缺少有效的 project.json 清单。|The package is missing a valid project.json manifest.
项目包不存在或超过体积限制。|The project package is missing or exceeds the size limit.
项目包在审查后发生变化，请重新选择。|The package changed after review. Select it again.
文件夹在项目包清单中包含多余的文件记录。|A folder has an unexpected file entry in the manifest.
项目包的文件清单或文件大小无效：{}|Invalid file entry or size: {}
项目包含有未列入清单的文件。|The package contains files missing from the manifest.
文件完整性校验失败：{}|File integrity check failed: {}
项目包已损坏或格式无效。|The project package is damaged or invalid.
未识别到处于 BOOTSEL 模式的 Pico。请按住 BOOTSEL 后重新接入。|No Pico in BOOTSEL mode detected. Hold BOOTSEL and reconnect.
检测到多块处于 BOOTSEL 模式的 Pico，请只保留要烧录的开发板。|Multiple Picos in BOOTSEL mode detected. Connect only the board you want to flash.
UF2 文件大小无效，请重新导入固件。|Invalid UF2 file size. Import the firmware again.
UF2 块 {} 无效，请重新导入固件。|Invalid UF2 block {}. Import the firmware again.
UF2 芯片系列与 {} {} 不匹配。|The UF2 chip family does not match {} {}.
BOOTSEL 设备发生变化，请重新连接目标 Pico 后再烧录。|The BOOTSEL device changed. Reconnect the target Pico and try again.
写入 UF2|Writing UF2
正在将 {} 写入 {} {}。|Writing {} to {} {}.
UF2 复制中断，请重新进入 BOOTSEL 后重试。|UF2 transfer interrupted. Enter BOOTSEL mode and try again.
等待重启|Waiting for restart
UF2 已传输，等待 BOOTSEL 盘符退出。|UF2 transferred. Waiting for the BOOTSEL drive to disconnect.
BOOTSEL 盘符未退出，请检查固件是否适用于这块板。|The BOOTSEL drive is still connected. Check that the firmware matches the board.
等待串口|Waiting for serial port
等待烧录后的 Pico USB 串口。|Waiting for the Pico USB serial port after flashing.
同时出现多个新 Pico 串口。请重新连接要烧录的板并重试。|Multiple new Pico serial ports appeared. Reconnect the target board and try again.
未识别到烧录后的 Pico 串口。请确认固件支持 MicroPython USB REPL，再重新烧录。|No Pico serial port appeared. Verify that the firmware supports MicroPython USB REPL and try again.
板载目标已是文件夹：{}|The target path is already a folder: {}
文件大小校验失败：{}|File size check failed: {}
连接串口|Connecting to serial port
正在连接 {} 的 MicroPython REPL。|Connecting to the MicroPython REPL on {}.
无法打开 {}。请关闭占用该串口的程序：{}|Cannot open {}. Close any program using the port: {}
{} 未响应 MicroPython REPL，请确认固件和 USB 串口：{}|No MicroPython REPL response from {}. Check the firmware and USB serial connection: {}
创建文件夹|Creating folder
创建文件夹 {} 失败：{}|Could not create folder {}: {}
上传文件|Uploading files
写入 {} 失败：{}|Could not write {}: {}
重启开发板|Restarting board
文件已写入，正在启动开发板。|Files uploaded. Restarting the board.
烧录完成|Flash complete
烧录完成。|Flash complete.`;

  let language = 'zh-CN';
  const exact = new Map();
  const templates = new Map();
  const runtimePatterns = [];
  for (const line of pairs.split('\n')) {
    const [source, target] = line.split('|');
    if (!source.includes('{}')) {
      exact.set(source, target);
      continue;
    }
    const [english, order] = target.split('\t');
    const translation = { english, order: order?.split(',').map(Number) };
    templates.set(source, translation);
    const escaped = source.split('{}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    runtimePatterns.push([new RegExp(`^${escaped.join('([\\s\\S]+?)')}$`), translation]);
  }

  function fill(template, values) {
    let index = 0;
    return template.replaceAll('{}', () => values[index++] ?? '');
  }

  function inEnglish({ english, order }, values) {
    return fill(english, order ? order.map((index) => values[index - 1]) : values);
  }

  function t(source, ...values) {
    if (language !== 'en') return values.length ? fill(source, values) : source;
    if (values.length) {
      const translation = templates.get(source);
      return translation ? inEnglish(translation, values) : fill(source, values);
    }
    return exact.get(source) ?? source;
  }

  function message(source) {
    if (language !== 'en' || !/[\u3400-\u9fff]/.test(source)) return source;
    const direct = exact.get(source);
    if (direct) return direct;
    for (const [pattern, translation] of runtimePatterns) {
      const match = pattern.exec(source);
      if (!match) continue;
      const values = match.slice(1);
      // Errors from the uploader can wrap an error emitted by a lower layer.
      if (source.includes('失败：') && values.length > 1) values[values.length - 1] = message(values.at(-1));
      if (source.includes('须填写 1–')) values[0] = t(values[0]);
      return inEnglish(translation, values);
    }
    return source;
  }

  function setLanguage(value) { language = value === 'en' ? 'en' : 'zh-CN'; }
  function locale() { return language === 'en' ? 'en-US' : 'zh-CN'; }

  return { t, message, setLanguage, locale };
})();

if (typeof module !== 'undefined') module.exports = i18n;
