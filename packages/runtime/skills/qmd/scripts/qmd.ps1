# QMD wrapper — sets CUDA env and calls QMD CLI
# Usage: powershell -File qmd.ps1 <args>
# Or source it: . qmd.ps1; qmd query "search terms"

$env:CUDA_PATH = "C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v13.1"
$env:PATH = "$env:CUDA_PATH\bin;$env:PATH"

$QMD_JS = "~\AppData\Roaming\npm\node_modules\@tobilu\qmd\dist\qmd.js"

function qmd {
    & node $QMD_JS @args 2>&1 | Out-String
}

# If called directly with args, run them
if ($args.Count -gt 0) {
    qmd @args
}

