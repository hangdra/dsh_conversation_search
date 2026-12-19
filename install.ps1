<#
.SYNOPSIS
Install this plugin into the running DeepSeek Harness Desktop profile.

.DESCRIPTION
The desktop profile is owned by the Electron application. This installer must
fully close DSH, install the local checkout with the bundled dsh command, and
then reopen DSH. It uses the desktop library shipped with DSH; it does not
download anything.
#>
[CmdletBinding()]
param(
    [switch]$Yes,
    [switch]$Check,
    [switch]$NoRestart,
    [string]$AppPath,
    [string]$CliPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ProductName = 'DeepSeek Harness'
$ProfileName = 'desktop'
$PluginDir = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$PackagePath = Join-Path $PluginDir 'package.json'
$ProfilePackagePath = $null

function Get-DshProcesses {
    @(Get-Process -Name $ProductName -ErrorAction SilentlyContinue)
}

function Get-JsonProperty {
    param(
        [Parameter(Mandatory = $true)]$InputObject,
        [Parameter(Mandatory = $true)][string]$Name
    )
    if ($null -eq $InputObject) { return $null }
    $property = $InputObject.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function Get-AppDirFromDesktopCli {
    param([string]$CliFile)
    if ([string]::IsNullOrWhiteSpace($CliFile)) { return $null }
    try {
        $full = [System.IO.Path]::GetFullPath($CliFile)
    } catch {
        return $null
    }
    $binDir = Split-Path -Parent $full
    if ((Split-Path -Leaf $binDir) -ne 'bin') { return $null }
    $cliDir = Split-Path -Parent $binDir
    if ((Split-Path -Leaf $cliDir) -ne 'cli') { return $null }
    $runtimeDir = Split-Path -Parent $cliDir
    if ((Split-Path -Leaf $runtimeDir) -ne 'runtime') { return $null }
    $resourcesDir = Split-Path -Parent $runtimeDir
    if ((Split-Path -Leaf $resourcesDir) -ne 'resources') { return $null }
    $appDir = Split-Path -Parent $resourcesDir
    $candidate = Join-Path $appDir "$ProductName.exe"
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $appDir }
    return $null
}

function Get-ProfileDirFromRunningHost {
    try {
        $hostProcesses = @(Get-CimInstance Win32_Process -Filter "Name = '$ProductName.exe'" -ErrorAction Stop)
    } catch {
        return $null
    }
    foreach ($process in $hostProcesses) {
        if ($null -eq $process.CommandLine) { continue }
        if ($process.CommandLine -notmatch 'dsh-desktop-host') { continue }
        foreach ($match in [regex]::Matches($process.CommandLine, '"[^"]+"|\S+')) {
            $token = $match.Value.Trim('"')
            if ($token -notmatch '\\profiles\\desktop$') { continue }
            if (Test-Path -LiteralPath $token -PathType Container) { return $token }
        }
    }
    return $null
}

function Stop-DshDesktop {
    $processes = @(Get-DshProcesses)
    if ($processes.Count -eq 0) { return }

    $main = $processes |
        Where-Object { $_.MainWindowHandle -ne 0 } |
        Select-Object -First 1
    if ($null -ne $main) {
        Write-Host 'Closing DSH...'
        [void]$main.CloseMainWindow()
    }

    $deadline = (Get-Date).AddSeconds(15)
    while ((@(Get-DshProcesses).Count -gt 0) -and ((Get-Date) -lt $deadline)) {
        Start-Sleep -Milliseconds 500
    }

    if (@(Get-DshProcesses).Count -gt 0) {
        Write-Host 'DSH did not exit normally; stopping the remaining DSH processes...'
        Get-DshProcesses | Stop-Process -Force -ErrorAction SilentlyContinue
        $deadline = (Get-Date).AddSeconds(5)
        while ((@(Get-DshProcesses).Count -gt 0) -and ((Get-Date) -lt $deadline)) {
            Start-Sleep -Milliseconds 250
        }
    }

    if (@(Get-DshProcesses).Count -gt 0) {
        throw 'DSH is still running. Quit it manually and run the installer again.'
    }
}

try {
    if (-not (Test-Path -LiteralPath $PackagePath -PathType Leaf)) {
        throw "package.json was not found next to install.ps1: $PackagePath"
    }
    $package = Get-Content -LiteralPath $PackagePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $PluginName = [string]$package.name
    if ([string]::IsNullOrWhiteSpace($PluginName)) {
        throw "The plugin package does not declare a name: $PackagePath"
    }
    $dshMetadata = Get-JsonProperty -InputObject $package -Name 'dsh'
    if ($null -eq (Get-JsonProperty -InputObject $dshMetadata -Name 'bundle')) {
        throw "The plugin package does not declare dsh.bundle: $PackagePath"
    }

    $installSpec = 'link:' + ($PluginDir -replace '\\', '/')

    $runningProcesses = @(Get-DshProcesses)
    $wasRunning = $runningProcesses.Count -gt 0
    $runningPaths = @(
        $runningProcesses |
            ForEach-Object { $_.Path } |
            Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
            Sort-Object -Unique
    )
    if ($runningPaths.Count -gt 1) {
        throw ("More than one DSH installation is running: " + ($runningPaths -join '; ') + '. Close all DSH windows and run the installer again.')
    }

    $appDir = $null
    $appExe = $null
    $cliFile = $null

    if (-not [string]::IsNullOrWhiteSpace($CliPath)) {
        $cliFile = (Resolve-Path -LiteralPath $CliPath -ErrorAction Stop).Path
        if (-not (Test-Path -LiteralPath $cliFile -PathType Leaf)) {
            throw "The dsh executable does not exist: $cliFile"
        }
    }

    if ($runningPaths.Count -eq 1) {
        $appExe = $runningPaths[0]
        $appDir = Split-Path -Parent $appExe
    } elseif (-not [string]::IsNullOrWhiteSpace($AppPath)) {
        $resolvedAppPath = (Resolve-Path -LiteralPath $AppPath -ErrorAction Stop).Path
        if (Test-Path -LiteralPath $resolvedAppPath -PathType Container) {
            $appExe = Join-Path $resolvedAppPath "$ProductName.exe"
        } else {
            $appExe = $resolvedAppPath
        }
        if (-not (Test-Path -LiteralPath $appExe -PathType Leaf)) {
            throw "The DSH executable was not found: $appExe"
        }
        $appDir = Split-Path -Parent $appExe
    }

    if ($null -eq $appDir -and $null -ne $cliFile) {
        $appDir = Get-AppDirFromDesktopCli -CliFile $cliFile
        if ($null -ne $appDir) { $appExe = Join-Path $appDir "$ProductName.exe" }
    }

    if ($null -eq $appDir) {
        $command = $null
        foreach ($candidate in @(Get-Command dsh -All -ErrorAction SilentlyContinue)) {
            if ($candidate.CommandType -ne 'Application' -or [string]::IsNullOrWhiteSpace($candidate.Source)) { continue }
            $derived = Get-AppDirFromDesktopCli -CliFile $candidate.Source
            if ($null -eq $derived) { continue }
            $command = $candidate
            $appDir = $derived
            if ($null -eq $cliFile) { $cliFile = $candidate.Source }
            $appExe = Join-Path $appDir "$ProductName.exe"
            break
        }
    }

    if ($null -eq $appDir) {
        $candidateDirs = @()
        if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
            $candidateDirs += (Join-Path $env:LOCALAPPDATA "Programs\$ProductName")
            $candidateDirs += (Join-Path $env:LOCALAPPDATA $ProductName)
        }
        if (-not [string]::IsNullOrWhiteSpace($env:ProgramFiles)) {
            $candidateDirs += (Join-Path $env:ProgramFiles $ProductName)
        }
        $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
        if (-not [string]::IsNullOrWhiteSpace($programFilesX86)) {
            $candidateDirs += (Join-Path $programFilesX86 $ProductName)
        }
        foreach ($directory in $candidateDirs) {
            if ([string]::IsNullOrWhiteSpace($directory)) { continue }
            $candidateExe = Join-Path $directory "$ProductName.exe"
            if (Test-Path -LiteralPath $candidateExe -PathType Leaf) {
                $appDir = $directory
                $appExe = $candidateExe
                break
            }
        }
    }

    if ($null -eq $appDir -or $null -eq $appExe -or -not (Test-Path -LiteralPath $appExe -PathType Leaf)) {
        throw "Could not locate the DSH Desktop installation. Start DSH once, or pass -AppPath <DeepSeek Harness.exe or its directory>."
    }

    if ($null -eq $cliFile) {
        $bundledCli = Join-Path $appDir 'resources\runtime\cli\bin\dsh.cmd'
        if (Test-Path -LiteralPath $bundledCli -PathType Leaf) {
            $cliFile = $bundledCli
        }
    }
    if ($null -eq $cliFile) {
        throw "Could not find the dsh command bundled with DSH at $appDir. Pass -CliPath <dsh.cmd>."
    }

    $detectedProfileDir = Get-ProfileDirFromRunningHost
    if ($null -ne $detectedProfileDir) {
        $dshHome = Split-Path -Parent (Split-Path -Parent $detectedProfileDir)
        $profileDir = $detectedProfileDir
    } else {
        if (-not [string]::IsNullOrWhiteSpace($env:DSH_HOME)) {
            $dshHome = $env:DSH_HOME
        } else {
            $dshHome = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.dsh'
        }
        $profileDir = Join-Path (Join-Path $dshHome 'profiles') $ProfileName
    }
    $ProfilePackagePath = Join-Path $profileDir 'package.json'
    if (-not (Test-Path -LiteralPath $ProfilePackagePath -PathType Leaf)) {
        throw "The desktop profile is not initialized ($ProfilePackagePath). Start DSH once, fully quit it, and run the installer again."
    }

    Write-Host "Plugin:  $PluginName"
    Write-Host "Source:  $PluginDir"
    Write-Host "DSH:     $appExe"
    Write-Host "Command: $cliFile"
    Write-Host "Profile: $profileDir"
    Write-Host "Install: $installSpec"
    $runningText = if ($wasRunning) { 'yes' } else { 'no' }
    Write-Host "Running: $runningText"

    if ($Check) {
        Write-Host 'Check completed; nothing was changed.'
        exit 0
    }

    if ($wasRunning -and (-not [string]::IsNullOrWhiteSpace($env:DSH_PROFILE) -or -not [string]::IsNullOrWhiteSpace($env:DSH_PROFILE_DIR))) {
        throw 'This installer is running from inside DSH. Closing DSH would terminate the installer. Run install.cmd or install.ps1 from a separate PowerShell window.'
    }

    if ($wasRunning -and -not $Yes) {
        Write-Host ''
        Write-Host 'DSH is running. The desktop profile must be fully closed while the plugin is installed.'
        Write-Host 'The installer will close DSH, install the plugin, and reopen DSH.'
        $answer = Read-Host 'Save any running work, then press Enter to continue (or type N to cancel)'
        if ($answer -match '^(?i:n|no)$') {
            Write-Host 'Cancelled; nothing was changed.'
            exit 0
        }
    }

    $reopen = $wasRunning -and -not $NoRestart
    try {
        if ($wasRunning) {
            Stop-DshDesktop
        }

        $previousDshHome = $env:DSH_HOME
        $previousErrorAction = $ErrorActionPreference
        try {
            $env:DSH_HOME = $dshHome
            # pnpm writes progress and peer warnings to stderr; those are not
            # PowerShell errors and must not abort the install.
            $ErrorActionPreference = 'Continue'
            & $cliFile plugin --profile $ProfileName add $installSpec
            $cliExitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $previousErrorAction
            if ($null -eq $previousDshHome) {
                Remove-Item Env:DSH_HOME -ErrorAction SilentlyContinue
            } else {
                $env:DSH_HOME = $previousDshHome
            }
        }
        if ($cliExitCode -ne 0) {
            throw "dsh plugin add failed with exit code $cliExitCode."
        }

        $profilePackage = Get-Content -LiteralPath $ProfilePackagePath -Raw -Encoding UTF8 | ConvertFrom-Json
        $profileDependencies = Get-JsonProperty -InputObject $profilePackage -Name 'dependencies'
        $dependency = Get-JsonProperty -InputObject $profileDependencies -Name $PluginName
        $profileDsh = Get-JsonProperty -InputObject $profilePackage -Name 'dsh'
        $profileSettings = Get-JsonProperty -InputObject $profileDsh -Name 'profile'
        $bundles = Get-JsonProperty -InputObject $profileSettings -Name 'bundles'
        if ([string]::IsNullOrWhiteSpace([string]$dependency)) {
            throw "Installation finished, but the profile does not list dependency $PluginName."
        }
        if ($null -eq $bundles -or ($bundles -notcontains $PluginName)) {
            throw "Installation finished, but the desktop profile does not select bundle $PluginName."
        }
    } finally {
        if ($reopen -and (@(Get-DshProcesses).Count -eq 0)) {
            Write-Host 'Reopening DSH...'
            $previousDshHome = $env:DSH_HOME
            try {
                $env:DSH_HOME = $dshHome
                Start-Process -FilePath $appExe | Out-Null
            } finally {
                if ($null -eq $previousDshHome) {
                    Remove-Item Env:DSH_HOME -ErrorAction SilentlyContinue
                } else {
                    $env:DSH_HOME = $previousDshHome
                }
            }
        }
    }

    if ($reopen) {
        Write-Host 'DSH was reopened. Open Plugins to confirm the bundle is enabled.'
    } elseif ($wasRunning) {
        Write-Host 'DSH was closed. Open it again to load the plugin.'
    } else {
        Write-Host 'Start DSH to load the plugin.'
    }
    Write-Host 'Installation completed.'
    exit 0
} catch {
    Write-Host ("Error: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
