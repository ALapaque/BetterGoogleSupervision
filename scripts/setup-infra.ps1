<#
  Infra Google Cloud / Firebase pour Nest Cam. Idempotent : peut être relancé sans risque.
  Prérequis : `gcloud auth login` et `firebase login` faits avec le compte propriétaire.

  Usage :
    ./scripts/setup-infra.ps1 -ProjectId nestcam-xxxxx -BillingAccount 0123AB-CDEF45-678901
#>
param(
  [Parameter(Mandatory)] [string] $ProjectId,
  [Parameter(Mandatory)] [string] $BillingAccount,
  [string] $ProjectName = 'Nest Cam',
  [string] $FirestoreLocation = 'europe-west1',
  # us-central1 / us-east1 / us-west1 seulement : quota « Always Free » de Cloud Storage
  [string] $BucketLocation = 'us-central1',
  [string] $Topic = 'sdm-events',
  [double] $BudgetAmount = 1
)
$ErrorActionPreference = 'Stop'
function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Exists([scriptblock]$cmd) { try { & $cmd 2>$null | Out-Null; return $LASTEXITCODE -eq 0 } catch { return $false } }

Step "Projet $ProjectId"
if (-not (Exists { gcloud projects describe $ProjectId --format=value(projectId) })) {
  gcloud projects create $ProjectId --name="$ProjectName"
}
gcloud config set project $ProjectId | Out-Null

Step 'Liaison facturation (Blaze)'
gcloud billing projects link $ProjectId --billing-account=$BillingAccount | Out-Null

Step 'Activation des APIs'
gcloud services enable `
  smartdevicemanagement.googleapis.com pubsub.googleapis.com secretmanager.googleapis.com `
  firestore.googleapis.com storage.googleapis.com firebasestorage.googleapis.com `
  fcm.googleapis.com fcmregistrations.googleapis.com firebase.googleapis.com identitytoolkit.googleapis.com `
  cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com `
  eventarc.googleapis.com cloudbilling.googleapis.com billingbudgets.googleapis.com `
  cloudresourcemanager.googleapis.com

Step "Alerte budget ($BudgetAmount, alertes à 50 / 90 / 100 %)"
$budgetName = "nest-cam-$ProjectId"
$existing = gcloud billing budgets list --billing-account=$BillingAccount --format="value(displayName)" 2>$null
if ($existing -notcontains $budgetName) {
  $currency = gcloud billing accounts describe $BillingAccount --format="value(currencyCode)" 2>$null
  if (-not $currency) { $currency = 'EUR' }
  gcloud billing budgets create --billing-account=$BillingAccount --display-name=$budgetName `
    --budget-amount="$BudgetAmount$currency" --filter-projects="projects/$ProjectId" `
    --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
}

Step 'Ajout de Firebase au projet'
if (-not ((firebase projects:list --json | ConvertFrom-Json).result.projectId -contains $ProjectId)) {
  firebase projects:addfirebase $ProjectId
}

Step "Firestore ($FirestoreLocation)"
if (-not (Exists { gcloud firestore databases describe --database='(default)' })) {
  gcloud firestore databases create --location=$FirestoreLocation --type=firestore-native
}

Step "Bucket média ($BucketLocation)"
$bucket = "$ProjectId-media"
if (-not (Exists { gcloud storage buckets describe "gs://$bucket" })) {
  gcloud storage buckets create "gs://$bucket" --location=$BucketLocation --uniform-bucket-level-access --default-storage-class=STANDARD
}
# Règle de cycle de vie : on garde l'historique 30 jours pour rester sous les 5 Go gratuits.
$lifecycle = Join-Path $env:TEMP 'nestcam-lifecycle.json'
'{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' | Set-Content -Encoding ascii $lifecycle
gcloud storage buckets update "gs://$bucket" --lifecycle-file=$lifecycle | Out-Null
# Rattache le bucket à Firebase pour que storage.rules s'applique.
$token = gcloud auth print-access-token
try {
  Invoke-RestMethod -Method Post -Headers @{ Authorization = "Bearer $token"; 'x-goog-user-project' = $ProjectId } `
    -Uri "https://firebasestorage.googleapis.com/v1beta/projects/$ProjectId/buckets/$($bucket):addFirebase" -ContentType 'application/json' -Body '{}' | Out-Null
} catch { if ($_.Exception.Response.StatusCode.value__ -ne 409) { throw } }

Step "Topic Pub/Sub $Topic + publisher sdm-publisher@googlegroups.com"
if (-not (Exists { gcloud pubsub topics describe $Topic })) {
  gcloud pubsub topics create $Topic --message-retention-duration=10m
}
gcloud pubsub topics add-iam-policy-binding $Topic --member='group:sdm-publisher@googlegroups.com' --role='roles/pubsub.publisher' | Out-Null

Step 'Secrets (conteneurs vides, valeurs ajoutées par sdm-authorize.mjs)'
foreach ($s in 'SDM_OAUTH_CLIENT_SECRET', 'SDM_REFRESH_TOKEN') {
  if (-not (Exists { gcloud secrets describe $s })) { gcloud secrets create $s --replication-policy=automatic }
}

Step 'Fichier .firebaserc'
@{ projects = @{ default = $ProjectId } } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $PSScriptRoot '..\.firebaserc')

Write-Host "`nInfra prête. Topic à saisir dans la console Device Access : projects/$ProjectId/topics/$Topic" -ForegroundColor Green
Write-Host "Bucket média : gs://$bucket"
