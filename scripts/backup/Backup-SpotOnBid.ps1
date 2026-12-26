<#
  Keeps a second copy of SpotOn Bid outside Supabase. It only ever reads from the live app.

  Keep this script in a folder only you can change: it runs on its own as you. The copies go to -Folder,
  which can be on a server. Use the server's own path (\\server\share\...), because a scheduled run may not see drive letters.

  Setup:  .\Backup-SpotOnBid.ps1 -Setup -Folder <where the copies go>   asks for the key, runs one backup, schedules a weekly one
  Run:    .\Backup-SpotOnBid.ps1 -Folder <where the copies go>          makes a backup now
  See "How to use these backups.txt" for what is saved and how to put it back.
#>
param(
  [switch]$Setup,
  [string]$Url = 'https://edpkozdugwberwfgenry.supabase.co',
  [string]$Folder = $PSScriptRoot,
  [int]$Keep = 26
)
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$TaskName = 'SpotOn Bid weekly backup'
$KeyFile = Join-Path $PSScriptRoot 'key.dat'
$Snapshots = Join-Path $Folder 'data'
$Files = Join-Path $Folder 'files'
$Replaced = Join-Path $Folder 'files-replaced'
$PageSize = 500
# A restricted view of the revisions table, which is saved in full.
$SkipViews = @('revision_records')
$script:Headers = @{}

function Write-Status([string]$Text) {
  # Also kept next to the script, for when the server can't be reached.
  foreach ($place in @($PSScriptRoot, $Folder) | Select-Object -Unique) {
    try { [IO.File]::WriteAllText([IO.Path]::Combine($place, 'LAST BACKUP.txt'), $Text) } catch { Write-Host "Could not write the status in $place." }
  }
  Write-Host $Text
}

function Read-Key {
  if (-not (Test-Path -LiteralPath $KeyFile)) { throw 'No key saved yet. Run this script with -Setup first.' }
  # Encrypted by Windows for this Windows account on this computer.
  $secure = Get-Content -LiteralPath $KeyFile | ConvertTo-SecureString
  $key = (New-Object Management.Automation.PSCredential 'key', $secure).GetNetworkCredential().Password
  $script:Headers = @{ apikey = $key }
  if ($key.StartsWith('eyJ')) { $script:Headers.Authorization = "Bearer $key" }
}

# One request, saved straight to a file so nothing is reformatted on the way. Returns the response headers.
function Save-Response([string]$Path, [string]$OutFile, [string]$Method = 'GET', [string]$Body, [hashtable]$Extra = @{}) {
  $all = $script:Headers + $Extra
  for ($try = 1; ; $try++) {
    try {
      $request = @{ Uri = $Url + $Path; Method = $Method; Headers = $all; OutFile = $OutFile; PassThru = $true
        UseBasicParsing = $true; TimeoutSec = 600; UserAgent = 'SpotOnBid-Backup/1.0' }
      if ($Body) { $request.Body = [Text.Encoding]::UTF8.GetBytes($Body); $request.ContentType = 'application/json' }
      return (Invoke-WebRequest @request).Headers
    } catch {
      $code = 0
      if ($_.Exception.PSObject.Properties['Response'] -and $_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
      # Trying again helps with a dropped connection, not with a refusal.
      if ($try -ge 3 -or ($code -ge 400 -and $code -lt 500 -and $code -ne 429)) { throw "Could not read $($Path.Split('?')[0]): $($_.Exception.Message)" }
      Start-Sleep -Seconds (5 * $try)
    }
  }
}

function Read-Json([string]$Path, [string]$Method = 'GET', [string]$Body) {
  $temp = [IO.Path]::GetTempFileName()
  try {
    [void](Save-Response $Path $temp $Method $Body)
    $parsed = ConvertFrom-Json ([IO.File]::ReadAllText($temp))
    return , @($parsed)
  } finally { Remove-Item -LiteralPath $temp -Force }
}

function Save-Tables([string]$Target) {
  $api = (Read-Json '/rest/v1/')[0]
  $counts = [ordered]@{}
  foreach ($table in ($api.definitions.PSObject.Properties | Sort-Object Name)) {
    $name = $table.Name
    if ($SkipViews -contains $name) { continue }
    $keys = @($table.Value.properties.PSObject.Properties |
      Where-Object { $_.Value.PSObject.Properties['description'] -and $_.Value.description -like '*<pk/>*' } |
      ForEach-Object { $_.Name })
    # Without a key the pages could overlap, so these are read in one go and must fit.
    $order = if ($keys) { '&order=' + ($keys -join ',') } else { '' }
    $offset = 0
    $total = $null
    for ($page = 1; $null -eq $total -or $offset -lt $total; $page++) {
      $out = Join-Path $Target ('{0}.{1:d4}.json' -f $name, $page)
      $reply = Save-Response "/rest/v1/$($name)?select=*$order&limit=$PageSize&offset=$offset" $out 'GET' '' @{ Prefer = 'count=exact' }
      $range = [string](@($reply['Content-Range'])[0])
      if ($range -notmatch '^(?:(\d+)-(\d+)|\*)/(\d+)$') { throw "$name did not report how many rows it has." }
      $total = [int]$Matches[3]
      if ($total -eq 0) { break }
      if (-not $Matches.ContainsKey(1) -or [int]$Matches[1] -ne $offset) { throw "$name changed while it was being read." }
      $offset = [int]$Matches[2] + 1
      if (-not $keys -and $offset -lt $total) { throw "$name has no key and does not fit on one page." }
    }
    $counts[$name] = $total
  }
  if ($counts.Count -eq 0 -or -not $counts.Contains('bids') -or $counts['bids'] -eq 0) { throw 'No bids came back, so this backup was not kept.' }
  return $counts
}

function Save-Users([string]$Target) {
  $count = 0
  for ($page = 1; ; $page++) {
    $out = Join-Path $Target ('_sign_in_accounts.{0:d4}.json' -f $page)
    [void](Save-Response "/auth/v1/admin/users?page=$page&per_page=200" $out)
    $got = @((ConvertFrom-Json ([IO.File]::ReadAllText($out))).users).Count
    $count += $got
    if ($got -lt 200) { return $count }
  }
}

function Get-StoredFiles([string]$Bucket, [string]$Prefix) {
  for ($offset = 0; ; $offset += 100) {
    $body = @{ prefix = $Prefix; limit = 100; offset = $offset; sortBy = @{ column = 'name'; order = 'asc' } } | ConvertTo-Json -Compress
    $items = Read-Json "/storage/v1/object/list/$Bucket" 'POST' $body
    foreach ($item in $items) {
      $path = if ($Prefix) { "$Prefix/$($item.name)" } else { $item.name }
      if ($null -eq $item.id) { Get-StoredFiles $Bucket $path }
      else { [pscustomobject]@{ Bucket = $Bucket; Path = $path; Size = [long]$item.metadata.size; Updated = $item.updated_at } }
    }
    if ($items.Count -lt 100) { return }
  }
}

function Get-LocalPath([string]$Root, [string]$Bucket, [string]$Path) {
  # Characters Windows does not allow in names are written as %XX. ".." can never climb out of the folder.
  $parts = foreach ($part in @($Bucket) + $Path.Split('/')) {
    $safe = [regex]::Replace($part, '[<>:"\\|?*%\x00-\x1f]', { param($m) '%{0:X2}' -f [int]$m.Value[0] })
    if ($safe -match '^\.+$|[. ]$') { $safe += '%' }
    $safe
  }
  return [IO.Path]::Combine([string[]](@($Root) + $parts))
}

function Save-StoredFiles([string]$Target) {
  $list = @(foreach ($bucket in (Read-Json '/storage/v1/bucket')) { Get-StoredFiles $bucket.id '' })
  $new = 0
  foreach ($file in $list) {
    $local = Get-LocalPath $Files $file.Bucket $file.Path
    $stamp = ([DateTimeOffset]$file.Updated).UtcDateTime
    if (Test-Path -LiteralPath $local) {
      $have = Get-Item -LiteralPath $local
      if ($have.Length -eq $file.Size -and [Math]::Abs(($have.LastWriteTimeUtc - $stamp).TotalSeconds) -lt 3) { continue }
      # The file was replaced in the app: keep the earlier one too.
      $old = Get-LocalPath (Join-Path $Replaced (Get-Date -Format 'yyyy-MM-dd_HHmmss')) $file.Bucket $file.Path
      [void](New-Item -ItemType Directory -Force -Path (Split-Path $old))
      Move-Item -LiteralPath $local -Destination $old
    }
    [void](New-Item -ItemType Directory -Force -Path (Split-Path $local))
    $escaped = ($file.Path.Split('/') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
    [void](Save-Response "/storage/v1/object/authenticated/$($file.Bucket)/$escaped" "$local.part")
    $got = (Get-Item -LiteralPath "$local.part").Length
    if ($got -ne $file.Size) { throw "$($file.Bucket)/$($file.Path) came back as $got bytes instead of $($file.Size)." }
    Move-Item -LiteralPath "$local.part" -Destination $local
    (Get-Item -LiteralPath $local).LastWriteTimeUtc = $stamp
    $new++
  }
  $json = ConvertTo-Json -InputObject $list -Depth 4
  [IO.File]::WriteAllText((Join-Path $Target '_files.json'), $json)
  $size = ($list | Measure-Object Size -Sum)
  return [ordered]@{ count = $list.Count; bytes = if ($list.Count) { [long]$size.Sum } else { 0 }; downloaded = $new }
}

function Invoke-Backup {
  Read-Key
  if (-not (Test-Path -LiteralPath $Folder)) { throw "Can't reach $Folder." }
  $name = Get-Date -Format 'yyyy-MM-dd_HHmmss'
  $partial = Join-Path $Snapshots "$name.unfinished"
  [void](New-Item -ItemType Directory -Force -Path $partial)
  $tables = Save-Tables $partial
  $users = Save-Users $partial
  $stored = Save-StoredFiles $partial
  $summary = [ordered]@{ made = (Get-Date).ToString('o'); source = $Url; sign_in_accounts = $users; files = $stored; rows = $tables }
  [IO.File]::WriteAllText((Join-Path $partial '_summary.json'), (ConvertTo-Json $summary -Depth 4))
  Rename-Item -LiteralPath $partial -NewName $name

  # Only finished backups made by this script, and leftovers of failed ones, are ever cleaned up.
  Get-ChildItem -LiteralPath $Snapshots -Directory | Where-Object { $_.Name -match '^\d{4}-\d\d-\d\d_\d{6}$' } |
    Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item -Recurse -Force
  Get-ChildItem -LiteralPath $Snapshots -Directory | Where-Object { $_.Name -match '^\d{4}-\d\d-\d\d_\d{6}\.unfinished$' } |
    Remove-Item -Recurse -Force

  $rows = ($tables.Values | Measure-Object -Sum).Sum
  $line = 'Backup worked on {0}. {1} bids, {2} rows in {3} tables, {4} files ({5:n0} MB, {6} new).' -f `
    (Get-Date -Format 'f'), $tables['bids'], $rows, $tables.Count, $stored.count, ($stored.bytes / 1MB), $stored.downloaded
  Write-Status $line
}

function Register-Weekly {
  $run = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -Folder "{1}"' -f $PSCommandPath, $Folder.TrimEnd('\')
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $run
  $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Friday -At '12:00'
  # If the computer is off then, it runs the next time the computer is on.
  $options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3)
  [void](Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $options -Force `
    -Description 'Copies SpotOn Bid data and files to this computer. Only reads from the live app.')
}

try {
  if ($Setup) {
    Write-Host 'Paste the Supabase secret key made for backups, then press Enter. It stays hidden and is encrypted for your Windows account.'
    $entered = Read-Host -AsSecureString 'Key'
    $entered | ConvertFrom-SecureString | Set-Content -LiteralPath $KeyFile
    Invoke-Backup
    Register-Weekly
    Write-Host 'Done. It will run again every Friday at noon, or the next time this computer is on.'
  } else { Invoke-Backup }
} catch {
  $problem = "Backup FAILED on $(Get-Date -Format 'f'). $($_.Exception.Message)"
  Write-Status $problem
  if (-not $Setup -and [Environment]::OSVersion.Platform -eq 'Win32NT') {
    [void](New-Object -ComObject WScript.Shell).Popup("$problem`n`nYour earlier backups are still there.", 0, 'SpotOn Bid backup', 48)
  }
  exit 1
}
