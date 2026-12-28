param([switch]$InstallOnly)

$ErrorActionPreference = 'Stop'
$appDir = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$runtime = Join-Path $appDir 'Runtime'
$architecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$electronVersion = '45.8.2'
$pythonVersion = '3.13.17'
$platforms = @{
    AMD64 = @{
        Electron = 'x64'; Python = 'amd64'
        ElectronHash = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
        PythonHash = '9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38'
    }
    ARM64 = @{
        Electron = 'arm64'; Python = 'arm64'
        ElectronHash = '5d12016a128e277d8f765daccd6102ceae349f526b6f77879fb7b75fe8a55e94'
        PythonHash = '7b58787a047b400edbfcb539aa3cdb4e2ed77bf0f22cae42b7c01cedd7dd6614'
    }
}

function Remove-SetupStage([string]$directory) {
    $resolved = (Get-Item -LiteralPath $directory).FullName
    if (![IO.Path]::GetDirectoryName($resolved).Equals($runtime, [StringComparison]::OrdinalIgnoreCase) -or
        [IO.Path]::GetFileName($resolved) -notmatch '^\.setup-[0-9a-f]{32}$') {
        throw 'Invalid runtime staging path.'
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}

function Get-ArchiveHash([string]$archive) {
    $sha = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($archive)
    try {
        return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '')
    } finally {
        $stream.Dispose()
        $sha.Dispose()
    }
}

function Install-Runtime([string]$name, [string]$executable, [string]$version, [string[]]$sources, [string]$sha256) {
    $destination = Join-Path $runtime $name
    $marker = Join-Path $destination '.runtime-version'
    $stamp = "$version-$architecture"
    if ((Test-Path -LiteralPath (Join-Path $destination $executable) -PathType Leaf) -and
        (Test-Path -LiteralPath $marker -PathType Leaf) -and ((Get-Content -LiteralPath $marker -Raw).Trim() -eq $stamp)) {
        Write-Host "  $name $version ready."
        return
    }

    $stage = Join-Path $runtime ('.setup-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    try {
        Write-Host "  Downloading $name $version ($architecture)..."
        $archive = Join-Path $stage 'download.zip'
        $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
        $verified = $false
        foreach ($url in $sources) {
            try {
                if (Test-Path -LiteralPath $curl) {
                    & $curl --fail --location --silent --show-error --connect-timeout 15 --speed-limit 20480 --speed-time 25 --max-time 900 --output $archive $url
                    if ($LASTEXITCODE -ne 0) { throw "Download failed for $name." }
                } else {
                    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 900
                }
                if ((Get-ArchiveHash $archive) -ne $sha256) { throw "Checksum check failed for $name." }
                $verified = $true
                break
            } catch {
                Write-Warning $_.Exception.Message
            }
        }
        if (!$verified) { throw "Could not obtain a verified $name archive." }

        Write-Host "  Extracting $name..."
        $extracted = Join-Path $stage 'extracted'
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $extracted)
        if (!(Test-Path -LiteralPath (Join-Path $extracted $executable) -PathType Leaf)) { throw "$executable is missing." }
        Set-Content -LiteralPath (Join-Path $extracted '.runtime-version') -Value $stamp -Encoding Ascii
        $previous = Join-Path $stage 'previous'
        if (Test-Path -LiteralPath $destination) { Move-Item -LiteralPath $destination -Destination $previous }
        try {
            Move-Item -LiteralPath $extracted -Destination $destination
        } catch {
            if (Test-Path -LiteralPath $previous) { Move-Item -LiteralPath $previous -Destination $destination }
            throw
        }
    } finally {
        if (!(Test-Path -LiteralPath $destination) -and (Test-Path -LiteralPath (Join-Path $stage 'previous'))) {
            Write-Warning 'The previous runtime is still in the setup folder.'
        } else {
            Remove-SetupStage $stage
        }
    }
}

try {
    if (!$platforms.ContainsKey($architecture)) { throw 'A Windows x64 or ARM64 computer is required.' }
    if (!(Test-Path -LiteralPath (Join-Path $appDir 'main.js') -PathType Leaf)) { throw 'Extract the entire PICO Flash Tool folder first.' }
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    if ((Get-Item -LiteralPath $runtime).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Runtime must be a local folder beside Start.bat.' }
    $tempDir = Join-Path $runtime 'temp'
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    $env:TEMP = $tempDir
    $env:TMP = $tempDir
    $env:TMPDIR = $tempDir
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Add-Type -AssemblyName System.IO.Compression.FileSystem

    $lock = [IO.File]::Open((Join-Path $runtime '.setup.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    try {
        $platform = $platforms[$architecture]
        $electronArchive = "electron-v$electronVersion-win32-$($platform.Electron).zip"
        $pythonArchive = "python-$pythonVersion-embed-$($platform.Python).zip"
        $electronSources = @(
            "https://github.com/electron/electron/releases/download/v$electronVersion/$electronArchive"
            "https://cdn.npmmirror.com/binaries/electron/v$electronVersion/$electronArchive"
        )
        Install-Runtime 'electron' 'electron.exe' $electronVersion $electronSources $platform.ElectronHash
        $pythonSources = @(
            "https://www.python.org/ftp/python/$pythonVersion/$pythonArchive"
            "https://cdn.npmmirror.com/binaries/python/$pythonVersion/$pythonArchive`?download=1"
        )
        Install-Runtime 'python' 'python.exe' $pythonVersion $pythonSources $platform.PythonHash
    } finally {
        $lock.Dispose()
    }

    if (!$InstallOnly) {
        $env:ELECTRON_RUN_AS_NODE = $null
        Write-Host '  Starting PICO Flash Tool...'
        Start-Process -FilePath (Join-Path $runtime 'electron\electron.exe') -ArgumentList ('"' + (Join-Path $appDir '.') + '"') -WorkingDirectory $appDir
    }
} catch {
    Write-Host "  $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
