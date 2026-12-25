param(
 [Parameter(Mandatory=$true)][string]$ArchivePath,
 [Parameter(Mandatory=$true)][ValidatePattern('^\d{8}$')][string]$CorpCode,
 [Parameter(Mandatory=$true)][ValidatePattern('^\d{4}-\d{2}-\d{2}$')][string]$PeriodStart,
 [Parameter(Mandatory=$true)][ValidatePattern('^\d{4}-\d{2}-\d{2}$')][string]$PeriodEnd
)
$ErrorActionPreference='Stop'
$map=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'financial-accounts.json') -Raw | ConvertFrom-Json
$file=Get-Item -LiteralPath $ArchivePath
if($file.Length -lt 22 -or $file.Length -gt 16MB){throw 'XBRL archive size out of bounds'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($file.FullName)
try {
 if($z.Entries.Count -gt 32 -or ($z.Entries | Measure-Object Length -Sum).Sum -gt 64MB){throw 'XBRL archive expansion out of bounds'}
 $name=('entity'+$CorpCode+'_'+$PeriodEnd+'.xbrl')
 $entries=@($z.Entries|Where-Object {$_.FullName -ceq $name})
 if($entries.Count -ne 1 -or $entries[0].Length -lt 1 -or $entries[0].Length -gt 8MB){throw 'XBRL exact issuer-period instance absent or too large'}
 $s=$entries[0].Open()
 try {
  $settings=New-Object System.Xml.XmlReaderSettings
  $settings.DtdProcessing=[System.Xml.DtdProcessing]::Prohibit
  $settings.XmlResolver=$null
  $settings.MaxCharactersInDocument=12000000
  $reader=[System.Xml.XmlReader]::Create($s,$settings)
  try {$doc=New-Object System.Xml.XmlDocument;$doc.XmlResolver=$null;$doc.Load($reader)}finally{$reader.Dispose()}
 }finally{$s.Dispose()}
 $root=$doc.DocumentElement
 if($root.LocalName -cne 'xbrl' -or $root.NamespaceURI -cne 'http://www.xbrl.org/2003/instance'){throw 'XBRL root namespace mismatch'}
 $ns=New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
 $ns.AddNamespace('x','http://www.xbrl.org/2003/instance')
 $ns.AddNamespace('d','http://xbrl.org/2006/xbrldi')
 function IsIfRS([string]$uri){return ($uri -cmatch '^http://xbrl\.ifrs\.org/taxonomy/\d{4}-\d{2}-\d{2}/ifrs-full$')}
 function QNameOk($node,[string]$q,[string]$local,[string]$nsType){
  $a=$q.Trim().Split(':');if($a.Count -ne 2 -or $a[1] -cne $local){return $false}
  $u=$node.GetNamespaceOfPrefix($a[0]);if($nsType -eq 'ifrs'){return (IsIfRS $u)}
  return ($u -ceq 'http://www.xbrl.org/2003/iso4217')
 }
 $ctx=@{}
 foreach($c in $root.SelectNodes('./x:context',$ns)){
  $id=$c.GetAttribute('id');if(!$id -or $ctx.ContainsKey($id)){throw 'XBRL duplicate or missing context ID'}
  $ctx[$id]='invalid'
  $ident=$c.SelectSingleNode('./x:entity/x:identifier',$ns)
  $members=@($c.SelectNodes('.//d:explicitMember|.//d:typedMember',$ns))
  if(!$ident -or $ident.InnerText.Trim() -cne $CorpCode -or $ident.GetAttribute('scheme') -cne 'http://dart.fss.or.kr/ifrs/CIK' -or $members.Count -ne 1){continue}
  $mem=$members[0];if($mem.LocalName -cne 'explicitMember' -or $mem.ParentNode.LocalName -cne 'segment' -or !(QNameOk $mem ($mem.GetAttribute('dimension')) 'ConsolidatedAndSeparateFinancialStatementsAxis' 'ifrs') -or !(QNameOk $mem $mem.InnerText 'ConsolidatedMember' 'ifrs')){continue}
  if($c.SelectNodes('./x:scenario/*',$ns).Count -ne 0 -or $mem.ParentNode.ChildNodes.Count -ne 1){continue}
  $instant=$c.SelectSingleNode('./x:period/x:instant',$ns);$start=$c.SelectSingleNode('./x:period/x:startDate',$ns);$end=$c.SelectSingleNode('./x:period/x:endDate',$ns)
  if($instant -and !$start -and !$end -and $instant.InnerText -ceq $PeriodEnd){$ctx[$id]='instant'}
  elseif(!$instant -and $start -and $end -and $start.InnerText -ceq $PeriodStart -and $end.InnerText -ceq $PeriodEnd){$ctx[$id]='duration'}
 }
 $unit=@{};foreach($u in $root.SelectNodes('./x:unit',$ns)){
  $id=$u.GetAttribute('id');if(!$id -or $unit.ContainsKey($id)){throw 'XBRL duplicate or missing unit ID'}
  $m=@($u.SelectNodes('./x:measure',$ns));$unit[$id]=($m.Count -eq 1 -and $u.ChildNodes.Count -eq 1 -and (QNameOk $m[0] $m[0].InnerText 'KRW' 'currency'))
 }
 $facts=@{};$owners=@{};$lists=@{}
 foreach($spec in $map.PSObject.Properties){
  $lists[$spec.Name]=New-Object System.Collections.Generic.List[object]
  foreach($concept in $spec.Value.ids){if($owners.ContainsKey($concept)){throw 'XBRL duplicate taxonomy owner'};$owners[$concept]=$spec.Name}
 }
 foreach($f in $root.ChildNodes){
  if($f.NodeType -ne [System.Xml.XmlNodeType]::Element -or !$f.HasAttribute('contextRef')){continue}
  $prefix=if($f.NamespaceURI -cmatch '^http://xbrl\.ifrs\.org/taxonomy/\d{4}-\d{2}-\d{2}/ifrs-full$'){'ifrs-full'}elseif($f.NamespaceURI -cmatch '^http://dart\.fss\.or\.kr/taxonomy/\d{4}-\d{2}-\d{2}/ifrs/dart$'){'dart'}else{''}
  if(!$prefix){continue}
  $concept=$prefix+'_'+$f.LocalName;$owner=$owners[$concept];if(!$owner){continue}
  $cr=$f.GetAttribute('contextRef');$ur=$f.GetAttribute('unitRef')
  if($ctx[$cr] -cne $map.$owner.period -or $unit[$ur] -ne $true -or $f.GetAttribute('nil','http://www.w3.org/2001/XMLSchema-instance') -in @('true','1') -or $f.InnerText.Trim() -notmatch '^-?\d+$'){continue}
  $v=0L;if(![long]::TryParse($f.InnerText.Trim(),[ref]$v) -or [math]::Abs([double]$v) -gt 9007199254740991){continue}
  $lists[$owner].Add([pscustomobject]@{concept=$concept;context=$cr;unit=$ur;decimals=$f.GetAttribute('decimals');value=$v})
 }
 foreach($spec in $map.PSObject.Properties){$list=$lists[$spec.Name];$facts[$spec.Name]=if($list.Count -eq 1){$list[0]}else{$null}}
 [pscustomobject]@{corpCode=$CorpCode;periodStart=$PeriodStart;periodEnd=$PeriodEnd;entry=$name;archiveBytes=$file.Length;archiveSHA256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant();facts=$facts;numericEvidenceOnly=$true}|ConvertTo-Json -Depth 6 -Compress
}finally{$z.Dispose()}
