$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$catalogPath = Join-Path $projectRoot 'dist\films.json'
$posterDirectory = Join-Path $projectRoot 'dist\posters'

try {
    Add-Type -AssemblyName System.Drawing
    $catalog = Get-Content -Raw -Encoding UTF8 -LiteralPath $catalogPath | ConvertFrom-Json
    New-Item -ItemType Directory -Path $posterDirectory -Force | Out-Null
    $posterRecords = @()
    foreach ($film in $catalog.films) {
        $filmId = [long]$film.id
        if ($filmId -le 0) { throw 'Invalid film ID in catalog.' }
        $sourceUrl = "https://st.kp.yandex.net/images/film_iphone/iphone360_$filmId.jpg"
        $destination = Join-Path $posterDirectory "$filmId.jpg"
        if (-not (Test-Path -LiteralPath $destination)) {
            Invoke-WebRequest -Uri $sourceUrl -OutFile $destination -UseBasicParsing -TimeoutSec 30
        }
        $posterImage = [System.Drawing.Image]::FromFile($destination)
        $jpegPath = $null
        try {
            if ($posterImage.Width -lt 150 -or $posterImage.Height -lt 200) { throw "Poster is too small: $filmId" }
            $posterWidth = $posterImage.Width
            $posterHeight = $posterImage.Height
            # The CDN can return PNG bytes even when its URL ends with .jpg.
            if ($posterImage.RawFormat.Guid -ne [System.Drawing.Imaging.ImageFormat]::Jpeg.Guid) {
                $jpegPath = Join-Path $posterDirectory "$filmId.normalized.jpg"
                $posterImage.Save($jpegPath, [System.Drawing.Imaging.ImageFormat]::Jpeg)
            }
        } finally { $posterImage.Dispose() }
        if ($jpegPath) { Move-Item -LiteralPath $jpegPath -Destination $destination -Force }
        $posterRecords += [PSCustomObject]@{ Id = $filmId; Width = $posterWidth; Height = $posterHeight; Hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash }
        $film | Add-Member -NotePropertyName poster -NotePropertyValue "posters/$filmId.jpg" -Force
        $film | Add-Member -NotePropertyName posterSourceUrl -NotePropertyValue $sourceUrl -Force
        Write-Output "Poster ready: $filmId"
    }
    if ($posterRecords.Hash.Count -ne ($posterRecords.Hash | Select-Object -Unique).Count) { throw 'Duplicate poster images detected; catalog was not updated.' }
    $json = $catalog | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText($catalogPath, $json + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
    Write-Output "Saved $($posterRecords.Count) posters and their source URLs."
} catch {
    [Console]::Error.WriteLine("[Kinopoisk posters] Download failed: $($_.Exception.Message)")
    exit 1
}
