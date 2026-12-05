//! Облачные сохранения поверх авторизации из `auth.rs`. Конфликт между устройствами
//! разрешается оптимистической блокировкой: клиент присылает `knownRevision` — последнюю
//! версию, которую он видел для этого слота; несовпадение с текущей в базе значит, что
//! слот изменили с другого устройства после последней синхронизации этого, и решать,
//! что оставить, должен игрок (сервер не выбирает сам).

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::CookieJar;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{auth, error::AppError, state::AppState};

const MIN_SLOT: i16 = 0;
const MAX_SLOT: i16 = 2;

fn validate_slot(slot: i16) -> Result<(), AppError> {
    if (MIN_SLOT..=MAX_SLOT).contains(&slot) {
        Ok(())
    } else {
        Err(AppError::BadRequest(format!("слот должен быть от {MIN_SLOT} до {MAX_SLOT}")))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSummary {
    slot: i16,
    revision: i64,
    /// Мс от эпохи — отдаём число, а не текст, чтобы не зависеть от часового пояса сессии
    /// Postgres и формата, который `Date` в браузере готова распарсить.
    updated_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResponse {
    slot: i16,
    data: Value,
    revision: i64,
    updated_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutSaveRequest {
    data: Value,
    /// Последняя ревизия, которую клиент видел для этого слота; `null`, если он никогда
    /// успешно синхронизировался (первая загрузка этого слота в облако).
    known_revision: Option<i64>,
}

/// Список слотов игрока с ревизией и датой — без самих данных: экран «Сохранения» сверяет
/// это с локальными слотами, прежде чем качать содержимое.
pub async fn list(State(state): State<AppState>, jar: CookieJar) -> Result<Json<Vec<SaveSummary>>, AppError> {
    let player_id = auth::session_player_id(&state, &jar).await?;
    let rows: Vec<(i16, i64, i64)> = sqlx::query_as(
        "SELECT slot, revision, (extract(epoch from updated_at) * 1000)::bigint
         FROM saves WHERE player_id = $1::uuid ORDER BY slot",
    )
    .bind(&player_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows.into_iter().map(|(slot, revision, updated_at)| SaveSummary { slot, revision, updated_at }).collect()))
}

pub async fn get(State(state): State<AppState>, jar: CookieJar, Path(slot): Path<i16>) -> Result<Json<SaveResponse>, AppError> {
    validate_slot(slot)?;
    let player_id = auth::session_player_id(&state, &jar).await?;

    let row: Option<(Value, i64, i64)> = sqlx::query_as(
        "SELECT data, revision, (extract(epoch from updated_at) * 1000)::bigint
         FROM saves WHERE player_id = $1::uuid AND slot = $2",
    )
    .bind(&player_id)
    .bind(slot)
    .fetch_optional(&state.pool)
    .await?;

    let (data, revision, updated_at) = row.ok_or_else(|| AppError::NotFound("сохранение не найдено".to_owned()))?;
    Ok(Json(SaveResponse { slot, data, revision, updated_at }))
}

pub async fn put(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i16>,
    Json(body): Json<PutSaveRequest>,
) -> Result<Json<SaveResponse>, AppError> {
    validate_slot(slot)?;
    let player_id = auth::session_player_id(&state, &jar).await?;

    // Блокируем строку на всё время решения — иначе два запроса от разных устройств
    // одновременно могли бы оба пройти проверку ревизии и один результат потерялся бы.
    let mut tx = state.pool.begin().await?;
    let existing: Option<(i64,)> =
        sqlx::query_as("SELECT revision FROM saves WHERE player_id = $1::uuid AND slot = $2 FOR UPDATE")
            .bind(&player_id)
            .bind(slot)
            .fetch_optional(&mut *tx)
            .await?;

    let Some((current_revision,)) = existing else {
        if body.known_revision.is_some() {
            return Err(AppError::BadRequest("в облаке нет этого слота, но клиент ждал уже синхронизированную ревизию".to_owned()));
        }
        let (revision, updated_at): (i64, i64) = sqlx::query_as(
            "INSERT INTO saves (player_id, slot, data) VALUES ($1::uuid, $2, $3::jsonb)
             RETURNING revision, (extract(epoch from updated_at) * 1000)::bigint",
        )
        .bind(&player_id)
        .bind(slot)
        .bind(&body.data)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        return Ok(Json(SaveResponse { slot, data: body.data, revision, updated_at }));
    };

    if body.known_revision != Some(current_revision) {
        // Конфликт: в облаке есть изменения, которых это устройство ещё не видело.
        // Отдаём актуальную версию целиком, чтобы клиент мог сразу предложить выбор.
        let (data, updated_at): (Value, i64) = sqlx::query_as(
            "SELECT data, (extract(epoch from updated_at) * 1000)::bigint
             FROM saves WHERE player_id = $1::uuid AND slot = $2",
        )
        .bind(&player_id)
        .bind(slot)
        .fetch_one(&mut *tx)
        .await?;
        return Err(AppError::SaveConflict(Box::new(SaveResponse { slot, data, revision: current_revision, updated_at })));
    }

    let (revision, updated_at): (i64, i64) = sqlx::query_as(
        "UPDATE saves SET data = $3::jsonb, revision = revision + 1, updated_at = now()
         WHERE player_id = $1::uuid AND slot = $2
         RETURNING revision, (extract(epoch from updated_at) * 1000)::bigint",
    )
    .bind(&player_id)
    .bind(slot)
    .bind(&body.data)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(SaveResponse { slot, data: body.data, revision, updated_at }))
}

pub async fn delete(State(state): State<AppState>, jar: CookieJar, Path(slot): Path<i16>) -> Result<StatusCode, AppError> {
    validate_slot(slot)?;
    let player_id = auth::session_player_id(&state, &jar).await?;
    sqlx::query("DELETE FROM saves WHERE player_id = $1::uuid AND slot = $2")
        .bind(&player_id)
        .bind(slot)
        .execute(&state.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
