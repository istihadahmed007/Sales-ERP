# SalesFlow ERP — Official Android App

Native **Kotlin + Jetpack Compose** mobile client for the **SalesFlow ERP** platform (`apps/api` NestJS `/api/v1`).

## Architecture & Tech Stack
- **UI**: Jetpack Compose + Material 3 + Navigation Compose (`MainActivity.kt`, `ui/screens/*`)
- **Pattern**: MVVM + Repository (`ui/viewmodel/*`, `data/repository/*`) with reactive Kotlin `Flow` / `StateFlow`
- **Networking**: Retrofit + OkHttp + Kotlinx Serialization (`core/network/*`)
  - Automated `Authorization: Bearer <token>` injection via `AuthInterceptor`
  - Synchronized token rotation via `TokenRefreshAuthenticator` (`POST /v1/auth/refresh`)
  - Prisma `Decimal`-safe `FlexibleDoubleSerializer`
- **Local Storage**:
  - **DataStore Preferences** encrypted with **Android Keystore AES-256-GCM** (`SessionPreferencesStore.kt`)
  - **Room SQLite** offline cache + durable `sync_queue` outbox (`core/database/*`)
- **Background Sync & Offline Engine**:
  - `SyncEngine` + `SyncRetryPolicy` + `SyncWorker` (`androidx.work.WorkManager`)
  - Exponential backoff retries, deterministic client `idempotencyKey` reuse (prevents duplicate financial postings), and optimistic `409 CONFLICT` resolution (`Keep Server` vs `Force Apply Draft`)
  - Explicit sync badges: `CONFIRMED`, `OFFLINE`, `PENDING_SYNC`, `SYNCING`, `FAILED`, `CONFLICT` — **never reports pending/offline/failed drafts as server-confirmed**
- **Push Notifications**: Firebase Cloud Messaging (`SalesFlowFirebaseMessagingService.kt`) synced with `POST /api/v1/me/push-token`

## Product Flavors
- `dev`: `http://10.0.2.2:4000/api` (`applicationIdSuffix = ".dev"`)
- `staging`: `https://staging-api.salesflow.example.com/api`
- `prod`: `https://api.salesflow.example.com/api`

## Firebase Setup (Optional for Local Dev)
1. Download `google-services.json` for `com.salesflow.erp.dev` (and prod) from Firebase Console into `apps/android/app/`.
2. Enable the `com.google.gms.google-services` Gradle plugin if distributing release APKs with FCM. Without `google-services.json`, `NotificationChannels.fetchAndSyncFcmToken` degrades safely without crashing.

## Build & Test Commands
Requires **JDK 17+** and Android Gradle wrapper / Gradle 8.11+:
```bash
# Run JVM unit tests (serialization, RBAC scope logic, retry policy, SyncEngine + MockWebServer)
./gradlew testDevDebugUnitTest

# Assemble dev debug APK
./gradlew assembleDevDebug
```
