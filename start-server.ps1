# =============================================================
#  CBETA 大藏经阅读器 一键启动 (PowerShell)
#  启动前自动清理:占用 8000 端口的进程 + 残留的 serve.py 进程
#  用法: powershell -ExecutionPolicy Bypass -File start-server.ps1 [端口]
# =============================================================
param(
    [int]$Port = 8000
)

$ErrorActionPreference = "SilentlyContinue"
Set-Location $PSScriptRoot

Write-Host "===== CBETA 大藏经阅读器 =====" -ForegroundColor Cyan

# ---------- [1/3] 清理旧进程 ----------
Write-Host "[1/3] 清理旧进程…"

# 1a. 杀掉占用指定端口的进程
$listeners = Get-NetTCPConnection -LocalPort $Port -State Listen
foreach ($c in $listeners) {
    $p = Get-Process -Id $c.OwningProcess
    if ($p) {
        Write-Host "  结束占用端口 $Port 的进程: $($p.ProcessName) (PID $($c.OwningProcess))"
        Stop-Process -Id $c.OwningProcess -Force
    }
}

# 1b. 杀掉残留的 serve.py 进程(窗口关闭后失联、未占用端口等)
$stale = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
    Where-Object { $_.CommandLine -like '*serve.py*' }
foreach ($p in $stale) {
    Write-Host "  结束残留服务器进程 (PID $($p.ProcessId))"
    Stop-Process -Id $p.ProcessId -Force
}

Start-Sleep -Milliseconds 800

# ---------- [2/3] 打开浏览器 ----------
Write-Host "[2/3] 打开浏览器…"
# ?v=2:一次性绕过开发期损坏响应留下的"中毒"缓存条目(URL 不同则不命中旧缓存)
$url = "http://127.0.0.1:$Port/app/?v=2"
Start-Process $url

# ---------- [3/3] 启动服务器(前台,关闭窗口即停止) ----------
Write-Host "[3/3] 启动服务器: $url  (Ctrl+C 或关闭本窗口退出)"
Write-Host ""
& python "$PSScriptRoot\tools\serve.py" $Port

Write-Host ""
Write-Host "服务器已退出。" -ForegroundColor Yellow
