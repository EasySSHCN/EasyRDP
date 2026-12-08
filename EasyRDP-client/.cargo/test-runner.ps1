# R-20261203-003 test runner: inject a Common-Controls v6 manifest for
# test exes that have no embedded manifest (lib unit-test harness).
#
# Why: tauri_build only embeds a manifest into bins. Test exes compiled by
# `cargo test` (lib harness, tests/ targets) otherwise resolve the static
# import comctl32!TaskDialogIndirect against comctl32 5.82 and die at process
# startup with 0xC0000139 STATUS_ENTRYPOINT_NOT_FOUND.
#
# Mechanism: when an exe has no embedded manifest, the Windows loader reads a
# side-by-side external manifest located next to the exe as "<exefull>.manifest".
# This runner writes our windows/tests.manifest there before starting the exe.
# Exes that already embed a manifest (tauri bins, cargo run) run untouched.
#
# Behavior contract:
#   exit code: forwarded from the target exe
#   stdio:     inherited (cargo test output stays live)
#   side files: writes "<exe>.manifest" next to the target exe only when it
#               lacks an embedded manifest (target/debug/deps cache dir)

$ErrorActionPreference = 'Stop'

if ($args.Count -lt 1) {
    Write-Error "usage: test-runner.ps1 <exe> [args...]"
    exit 2
}

$exe = $args[0]
$rest = @()
if ($args.Count -gt 1) { $rest = $args[1..($args.Count - 1)] }

if (-not (Test-Path -LiteralPath $exe)) {
    Write-Error "test-runner: target exe not found: $exe"
    exit 2
}

# Detect an embedded manifest: RT_MANIFEST resources are XML and always start
# with "<assembly" (stored as ASCII/UTF-8 inside the PE resource section).
$hasEmbeddedManifest = $false
try {
    $bytes = [IO.File]::ReadAllBytes($exe)
    $ascii = [Text.Encoding]::ASCII.GetString($bytes)
    $hasEmbeddedManifest = $ascii.Contains('<assembly')
} catch {
    # If we cannot read the exe, just run it unmodified.
    $hasEmbeddedManifest = $true
}

if (-not $hasEmbeddedManifest) {
    $manifestSource = Join-Path $PSScriptRoot '..\src-tauri\windows\tests.manifest'
    $manifestTarget = "$exe.manifest"
    # Idempotent: always refresh the side manifest from the repo source, so a
    # stale leftover from a previous build can never shadow an updated source.
    Copy-Item -LiteralPath $manifestSource -Destination $manifestTarget -Force
}

& $exe @rest
exit $LASTEXITCODE
