# Le token est chiffre par Windows : lisible seulement par ce compte, sur ce PC.
$ErrorActionPreference = 'Stop'
$s = Read-Host "Colle le token du bot (il reste cache), puis Entree" -AsSecureString
if ($s.Length -lt 50) { Write-Host "Trop court : ce n'est pas un token. Rien n'est enregistre."; exit 1 }
$s | ConvertFrom-SecureString | Set-Content -LiteralPath "$PSScriptRoot\token.dpapi" -Encoding ascii
Write-Host "Token enregistre."
