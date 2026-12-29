# Stop only the local campus instance. Keep the database volume and local files.
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$jobs = Get-Content "$PSScriptRoot\.env.local-data\processes.json" -Raw | ConvertFrom-Json
$processes = Get-CimInstance Win32_Process
foreach ($process in $processes) {
    $api = ($process.ProcessId -eq $jobs.backend -or $process.ParentProcessId -eq $jobs.backend) -and
        $process.CommandLine -like "*$PSScriptRoot\campus.py* --serve"
    $web = $process.ProcessId -eq $jobs.frontend -and
        $process.CommandLine -like "*$root\frontend\node_modules\vite\bin\vite.js* --host 127.0.0.1 --port 3004 --strictPort"
    $marks = ($process.ProcessId -eq $jobs.marks -or $process.ParentProcessId -eq $jobs.marks) -and
        $process.CommandLine -like "*$PSScriptRoot\campus.py* --marks-worker"
    if ($api -or $web -or $marks) {
        Stop-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
    }
}
docker compose -p fsktm-campus -f "$PSScriptRoot\compose.yaml" stop db
